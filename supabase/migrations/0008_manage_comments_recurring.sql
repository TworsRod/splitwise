-- Removing people (hidden, never erased, so old expenses still make sense) and archiving trips
alter table public.members add column removed_at timestamptz;
alter table public.trips add column archived_at timestamptz;

create or replace function public.is_member(t uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from members where trip_id = t and user_id = auth.uid() and removed_at is null);
$$;

create or replace function public.trip_preview(code text) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'name', t.name,
    'unclaimed', coalesce((select jsonb_agg(jsonb_build_object('id', m.id, 'name', m.name) order by m.created_at)
                           from members m where m.trip_id = t.id and m.is_placeholder and m.removed_at is null), '[]'::jsonb))
  from trips t where t.invite_code = code;
$$;

create or replace function public.join_trip_as(code text, my_name text, claim uuid default null) returns uuid
language plpgsql security definer set search_path = public as $$
declare t trips;
begin
  if auth.uid() is null then raise exception 'not signed in'; end if;
  select * into t from trips where invite_code = code;
  if not found then raise exception 'invalid invite'; end if;
  if exists (select 1 from members where trip_id = t.id and user_id = auth.uid()) then
    update members set removed_at = null where trip_id = t.id and user_id = auth.uid();  -- rejoining via the link
    return t.id;
  end if;
  if claim is not null then
    update members set user_id = auth.uid(), is_placeholder = false
    where id = claim and trip_id = t.id and is_placeholder and removed_at is null;
    if not found then raise exception 'that name was already taken'; end if;
  else
    insert into members(trip_id, user_id, name) values (t.id, auth.uid(), trim(my_name));
  end if;
  return t.id;
end $$;

create function public.update_trip(p_trip uuid, p_name text, p_currency text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not is_member(p_trip) then raise exception 'not a member of this trip'; end if;
  if upper(p_currency) <> (select currency from trips where id = p_trip) and
     (exists (select 1 from expenses where trip_id = p_trip and deleted_at is null)
      or exists (select 1 from settlements where trip_id = p_trip and undone_at is null)) then
    raise exception 'the home currency can only change before any expenses or payments are added';
  end if;
  update trips set name = trim(p_name), currency = upper(p_currency) where id = p_trip;
end $$;

create function public.set_archived(p_trip uuid, p_archived boolean) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not is_member(p_trip) then raise exception 'not a member of this trip'; end if;
  update trips set archived_at = case when p_archived then now() else null end where id = p_trip;
end $$;

create function public.rename_member(p_member uuid, p_name text) returns void
language plpgsql security definer set search_path = public as $$
begin
  update members set name = trim(p_name)
  where id = p_member and is_member(trip_id) and char_length(trim(p_name)) between 1 and 40;
  if not found then raise exception 'could not rename'; end if;
end $$;

create function public.remove_member(p_member uuid) returns void
language plpgsql security definer set search_path = public as $$
declare tid uuid; bal bigint;
begin
  select trip_id into tid from members where id = p_member and removed_at is null;
  if tid is null or not is_member(tid) then raise exception 'could not remove'; end if;
  select coalesce((select sum(amount_trip_cents) from expenses where trip_id = tid and paid_by = p_member and deleted_at is null), 0)
       - coalesce((select sum(es.cents) from expense_shares es join expenses e on e.id = es.expense_id
                   where e.trip_id = tid and e.deleted_at is null and es.member_id = p_member), 0)
       + coalesce((select sum(cents) from settlements where trip_id = tid and undone_at is null and from_member = p_member), 0)
       - coalesce((select sum(cents) from settlements where trip_id = tid and undone_at is null and to_member = p_member), 0)
  into bal;
  if bal <> 0 then raise exception 'they still have an unsettled balance; settle up first'; end if;
  update members set removed_at = now() where id = p_member;
end $$;

create function public.edit_settlement(p_id uuid, p_cents bigint) returns void
language plpgsql security definer set search_path = public as $$
begin
  if p_cents <= 0 then raise exception 'amount must be above zero'; end if;
  update settlements set cents = p_cents where id = p_id and undone_at is null and is_member(trip_id);
  if not found then raise exception 'payment not found'; end if;
end $$;

-- Edits keep a thread id so comments follow an expense through its edits
alter table public.expenses add column root_id uuid, add column recurring_id uuid;

create or replace function public.save_expense_v2(
  p_id uuid, p_trip uuid, p_description text, p_paid_by uuid, p_amount_cents bigint,
  p_currency text, p_rate numeric, p_amount_trip_cents bigint, p_mode text, p_date date, p_shares jsonb,
  p_category text, p_note text, p_items jsonb
) returns uuid language plpgsql security definer set search_path = public as $$
declare eid uuid; total bigint; root uuid; rec uuid;
begin
  if not is_member(p_trip) then raise exception 'not a member of this trip'; end if;
  if not exists (select 1 from members where id = p_paid_by and trip_id = p_trip) then
    raise exception 'payer is not in this trip'; end if;
  select coalesce(sum((value)::bigint), 0) into total from jsonb_each_text(p_shares);
  if total <> p_amount_trip_cents then raise exception 'shares do not add up to the total'; end if;
  if exists (select 1 from jsonb_object_keys(p_shares) k
             where not exists (select 1 from members where id = k::uuid and trip_id = p_trip)) then
    raise exception 'a share belongs to someone outside this trip'; end if;

  if p_id is not null then
    update expenses set deleted_at = now() where id = p_id and trip_id = p_trip and deleted_at is null
      returning coalesce(root_id, id), recurring_id into root, rec;
    if not found then raise exception 'expense not found'; end if;
  end if;
  insert into expenses(trip_id, description, paid_by, amount_cents, currency, rate, amount_trip_cents,
                       split_mode, spent_on, category, note, items, root_id, recurring_id)
  values (p_trip, trim(p_description), p_paid_by, p_amount_cents, upper(p_currency), p_rate, p_amount_trip_cents,
          p_mode, coalesce(p_date, current_date), coalesce(p_category, 'other'), nullif(trim(p_note), ''), p_items, root, rec)
  returning id into eid;
  insert into expense_shares(expense_id, member_id, cents)
    select eid, k::uuid, v::bigint from jsonb_each_text(p_shares) as t(k, v);
  return eid;
end $$;

-- Comments
create table public.expense_comments (
  id uuid primary key default gen_random_uuid(),
  trip_id uuid not null references public.trips(id) on delete cascade,
  root_id uuid not null,
  member_id uuid not null references public.members(id),
  body text not null check (char_length(body) between 1 and 500),
  created_at timestamptz not null default now(),
  removed_at timestamptz
);
create index on public.expense_comments (trip_id, root_id);
alter table public.expense_comments enable row level security;
create policy "members read comments" on public.expense_comments
  for select using (public.is_member(trip_id));

create function public.add_comment(p_trip uuid, p_root uuid, p_body text) returns uuid
language plpgsql security definer set search_path = public as $$
declare me uuid; cid uuid;
begin
  select id into me from members where trip_id = p_trip and user_id = auth.uid() and removed_at is null;
  if me is null then raise exception 'not a member of this trip'; end if;
  if not exists (select 1 from expenses where trip_id = p_trip and coalesce(root_id, id) = p_root) then
    raise exception 'expense not found'; end if;
  insert into expense_comments(trip_id, root_id, member_id, body) values (p_trip, p_root, me, trim(p_body))
    returning id into cid;
  return cid;
end $$;

create function public.remove_comment(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  update expense_comments c set removed_at = now()
  where c.id = p_id and c.removed_at is null
    and c.member_id in (select id from members where user_id = auth.uid());
end $$;

-- Recurring expenses: copied forward whenever someone opens the trip (no background scheduler needed)
create table public.recurring_expenses (
  id uuid primary key default gen_random_uuid(),
  trip_id uuid not null references public.trips(id) on delete cascade,
  description text not null, paid_by uuid not null references public.members(id),
  amount_cents bigint not null, currency text not null, rate numeric not null, amount_trip_cents bigint not null,
  category text not null, note text, shares jsonb not null,
  frequency text not null check (frequency in ('daily','weekly','monthly')),
  next_on date not null, ends_on date,
  created_at timestamptz not null default now(), stopped_at timestamptz
);
alter table public.recurring_expenses enable row level security;
create policy "members read recurring" on public.recurring_expenses
  for select using (public.is_member(trip_id));

create function public.make_recurring(p_expense uuid, p_frequency text, p_ends date) returns uuid
language plpgsql security definer set search_path = public as $$
declare e expenses; rid uuid; nxt date;
begin
  select * into e from expenses where id = p_expense and deleted_at is null;
  if not found or not is_member(e.trip_id) then raise exception 'expense not found'; end if;
  nxt := e.spent_on + case p_frequency when 'daily' then interval '1 day' when 'weekly' then interval '7 days' else interval '1 month' end;
  insert into recurring_expenses(trip_id, description, paid_by, amount_cents, currency, rate, amount_trip_cents,
                                 category, note, shares, frequency, next_on, ends_on)
  select e.trip_id, e.description, e.paid_by, e.amount_cents, e.currency, e.rate, e.amount_trip_cents, e.category, e.note,
         (select jsonb_object_agg(member_id, cents) from expense_shares where expense_id = e.id), p_frequency, nxt, p_ends
  returning id into rid;
  update expenses set recurring_id = rid where id = e.id;
  return rid;
end $$;

create function public.stop_recurring(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  update recurring_expenses set stopped_at = now() where id = p_id and stopped_at is null and is_member(trip_id);
end $$;

create function public.catch_up_recurring(p_trip uuid) returns integer
language plpgsql security definer set search_path = public as $$
declare r recurring_expenses; made int := 0; guard int; eid uuid;
begin
  if not is_member(p_trip) then return 0; end if;
  for r in select * from recurring_expenses where trip_id = p_trip and stopped_at is null and next_on <= current_date
           for update skip locked loop
    guard := 0;
    while r.next_on <= current_date and (r.ends_on is null or r.next_on <= r.ends_on) and guard < 62 loop
      insert into expenses(trip_id, description, paid_by, amount_cents, currency, rate, amount_trip_cents,
                           split_mode, spent_on, category, note, recurring_id)
      values (r.trip_id, r.description, r.paid_by, r.amount_cents, r.currency, r.rate, r.amount_trip_cents,
              'exact', r.next_on, r.category, r.note, r.id) returning id into eid;
      insert into expense_shares(expense_id, member_id, cents)
        select eid, k::uuid, v::bigint from jsonb_each_text(r.shares) as t(k, v);
      made := made + 1; guard := guard + 1;
      r.next_on := r.next_on + case r.frequency when 'daily' then interval '1 day' when 'weekly' then interval '7 days' else interval '1 month' end;
    end loop;
    update recurring_expenses set next_on = r.next_on,
      stopped_at = case when r.ends_on is not null and r.next_on > r.ends_on then now() else null end
    where id = r.id;
  end loop;
  return made;
end $$;

revoke all on function public.update_trip, public.set_archived, public.rename_member, public.remove_member,
  public.edit_settlement, public.add_comment, public.remove_comment, public.make_recurring,
  public.stop_recurring, public.catch_up_recurring from public, anon;
grant execute on function public.update_trip, public.set_archived, public.rename_member, public.remove_member,
  public.edit_settlement, public.add_comment, public.remove_comment, public.make_recurring,
  public.stop_recurring, public.catch_up_recurring to authenticated;

alter publication supabase_realtime add table public.expense_comments;
