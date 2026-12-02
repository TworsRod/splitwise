-- Keep-alive: a harmless query the scheduled GitHub Action calls so the free project never looks idle
create function public.keepalive() returns boolean
language sql stable security definer set search_path = public as $$
  select (select count(*) from trips) >= 0;
$$;
grant execute on function public.keepalive() to anon, authenticated;

-- Trip owner (the creator). Falls back to any member if the owner has left or lost access.
alter table public.trips add column owner_user uuid, add column budget_cents bigint check (budget_cents > 0);
update public.trips t set owner_user = (select m.user_id from members m where m.trip_id = t.id order by m.created_at limit 1)
where t.owner_user is null;

create or replace function public.create_trip(trip_name text, trip_currency text, my_name text)
returns text language plpgsql security definer set search_path = public as $$
declare t trips;
begin
  if auth.uid() is null then raise exception 'not signed in'; end if;
  insert into trips(name, currency, owner_user) values (trim(trip_name), upper(trip_currency), auth.uid()) returning * into t;
  insert into members(trip_id, user_id, name) values (t.id, auth.uid(), trim(my_name));
  return t.invite_code;
end $$;

create function public.is_owner(t uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select is_member(t) and (
    (select owner_user from trips where id = t) = auth.uid()
    or not exists (select 1 from members m join trips x on x.id = m.trip_id
                   where x.id = t and m.user_id = x.owner_user and m.removed_at is null));
$$;
revoke all on function public.is_owner from public, anon;
grant execute on function public.is_owner to authenticated;

create or replace function public.update_trip(p_trip uuid, p_name text, p_currency text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not is_owner(p_trip) then raise exception 'only the person who created the trip can change this'; end if;
  if upper(p_currency) <> (select currency from trips where id = p_trip) and
     (exists (select 1 from expenses where trip_id = p_trip and deleted_at is null)
      or exists (select 1 from settlements where trip_id = p_trip and undone_at is null)) then
    raise exception 'the home currency can only change before any expenses or payments are added';
  end if;
  update trips set name = trim(p_name), currency = upper(p_currency) where id = p_trip;
end $$;

create or replace function public.set_archived(p_trip uuid, p_archived boolean) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not is_owner(p_trip) then raise exception 'only the person who created the trip can do this'; end if;
  update trips set archived_at = case when p_archived then now() else null end where id = p_trip;
end $$;

create function public.set_budget(p_trip uuid, p_cents bigint) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not is_member(p_trip) then raise exception 'not a member of this trip'; end if;
  update trips set budget_cents = nullif(p_cents, 0) where id = p_trip;
end $$;

create function public.regenerate_invite(p_trip uuid) returns text
language plpgsql security definer set search_path = public as $$
declare c text;
begin
  if not is_owner(p_trip) then raise exception 'only the person who created the trip can do this'; end if;
  update trips set invite_code = encode(extensions.gen_random_bytes(9), 'hex') where id = p_trip returning invite_code into c;
  return c;
end $$;

-- You can remove yourself; removing someone else is for the owner. Renaming: yourself, a not-yet-joined person, or the owner.
create or replace function public.remove_member(p_member uuid) returns void
language plpgsql security definer set search_path = public as $$
declare tid uuid; uid uuid; bal bigint;
begin
  select trip_id, user_id into tid, uid from members where id = p_member and removed_at is null;
  if tid is null or not is_member(tid) then raise exception 'could not remove'; end if;
  if uid <> auth.uid() and not is_owner(tid) then raise exception 'only the trip creator can remove other people'; end if;
  select coalesce((select sum(amount_trip_cents) from expenses where trip_id = tid and paid_by = p_member and deleted_at is null), 0)
       - coalesce((select sum(es.cents) from expense_shares es join expenses e on e.id = es.expense_id
                   where e.trip_id = tid and e.deleted_at is null and es.member_id = p_member), 0)
       + coalesce((select sum(cents) from settlements where trip_id = tid and undone_at is null and from_member = p_member), 0)
       - coalesce((select sum(cents) from settlements where trip_id = tid and undone_at is null and to_member = p_member), 0)
  into bal;
  if bal <> 0 then raise exception 'they still have an unsettled balance; settle up first'; end if;
  update members set removed_at = now() where id = p_member;
end $$;

create or replace function public.rename_member(p_member uuid, p_name text) returns void
language plpgsql security definer set search_path = public as $$
begin
  update members m set name = trim(p_name)
  where m.id = p_member and is_member(m.trip_id) and char_length(trim(p_name)) between 1 and 40
    and (m.user_id = auth.uid() or m.is_placeholder or is_owner(m.trip_id));
  if not found then raise exception 'could not rename'; end if;
end $$;

-- Optional PayNow number, saved on your own row so friends can pay you by QR
alter table public.members add column paynow text check (paynow ~ '^[0-9+ ]{8,16}$');
create function public.set_my_paynow(p_trip uuid, p_value text) returns void
language plpgsql security definer set search_path = public as $$
begin
  update members set paynow = nullif(trim(p_value), '') where trip_id = p_trip and user_id = auth.uid() and removed_at is null;
end $$;

-- Undo a delete. Only when nothing newer already replaced it.
create function public.restore_expense(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare e expenses;
begin
  select * into e from expenses where id = p_id and deleted_at is not null;
  if not found or not is_member(e.trip_id) then raise exception 'expense not found'; end if;
  if exists (select 1 from expenses x where x.trip_id = e.trip_id and x.deleted_at is null
             and coalesce(x.root_id, x.id) = coalesce(e.root_id, e.id)) then
    raise exception 'a newer version of this expense already exists'; end if;
  update expenses set deleted_at = null where id = p_id;
end $$;

-- Forget me: detach this account from every trip (needs zero balances), keeping the group's numbers intact
create function public.forget_me() returns void
language plpgsql security definer set search_path = public as $$
declare m members; bal bigint;
begin
  for m in select * from members where user_id = auth.uid() and removed_at is null loop
    select coalesce((select sum(amount_trip_cents) from expenses where trip_id = m.trip_id and paid_by = m.id and deleted_at is null), 0)
         - coalesce((select sum(es.cents) from expense_shares es join expenses e on e.id = es.expense_id
                     where e.trip_id = m.trip_id and e.deleted_at is null and es.member_id = m.id), 0)
         + coalesce((select sum(cents) from settlements where trip_id = m.trip_id and undone_at is null and from_member = m.id), 0)
         - coalesce((select sum(cents) from settlements where trip_id = m.trip_id and undone_at is null and to_member = m.id), 0)
    into bal;
    if bal <> 0 then raise exception 'settle up in "%" first', (select name from trips where id = m.trip_id); end if;
  end loop;
  update members set name = 'Former member', paynow = null, removed_at = now(), is_placeholder = true,
                     user_id = gen_random_uuid()
  where user_id = auth.uid() and removed_at is null;
end $$;

revoke all on function public.set_budget, public.regenerate_invite, public.set_my_paynow, public.restore_expense, public.forget_me from public, anon;
grant execute on function public.set_budget, public.regenerate_invite, public.set_my_paynow, public.restore_expense, public.forget_me to authenticated;
