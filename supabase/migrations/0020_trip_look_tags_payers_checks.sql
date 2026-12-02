-- 0020: trip dates and cover, tags, several payers, up to 3 receipts, tighter server checks,
-- a small error log, usage limits, one-call home balances, and payments that can't be recorded twice.
-- Everything is additive: old expenses keep working exactly as they are.

-- ---------------------------------------------------------------- trip dates, emoji and colour
alter table public.trips
  add column start_on date,
  add column end_on date,
  add column emoji text check (emoji is null or char_length(emoji) <= 8),
  add column hue smallint check (hue is null or hue between 0 and 359),
  add constraint trips_dates_ok check (start_on is null or end_on is null or end_on >= start_on);

create function public.set_trip_look(p_trip uuid, p_start date, p_end date, p_emoji text, p_hue int) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform public.require_email();
  perform public.require_unlocked(p_trip);
  if not is_member(p_trip) then raise exception 'not a member of this trip'; end if;
  if p_start is not null and p_end is not null and p_end < p_start then raise exception 'the end date is before the start date'; end if;
  update trips set start_on = p_start, end_on = p_end, emoji = nullif(trim(p_emoji), ''), hue = p_hue where id = p_trip;
end $$;
revoke execute on function public.set_trip_look(uuid, date, date, text, int) from public, anon;
grant execute on function public.set_trip_look(uuid, date, date, text, int) to authenticated;

-- ---------------------------------------------------------------- tags, extra receipts, several payers
alter table public.expenses
  add column tags text[] not null default '{}',
  add column receipt_paths text[] not null default '{}';

create table public.expense_payers (
  expense_id uuid not null references public.expenses(id) on delete cascade,
  member_id uuid not null references public.members(id) on delete cascade,
  cents bigint not null check (cents > 0),
  primary key (expense_id, member_id)
);
alter table public.expense_payers enable row level security;
create policy "members read payers" on public.expense_payers for select
  using (exists (select 1 from public.expenses e where e.id = expense_payers.expense_id and public.is_member(e.trip_id)));

create function public.set_receipts(p_expense uuid, p_paths text[]) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform public.require_email();
  perform public.require_unlocked((select trip_id from expenses where id = p_expense));
  if cardinality(p_paths) > 3 then raise exception 'at most 3 receipt photos'; end if;
  update expenses set receipt_paths = p_paths, receipt_path = p_paths[1]
  where id = p_expense and is_member(trip_id)
    and not exists (select 1 from unnest(p_paths) x where x not like trip_id::text || '/%');
end $$;
revoke execute on function public.set_receipts(uuid, text[]) from public, anon;
grant execute on function public.set_receipts(uuid, text[]) to authenticated;

-- ---------------------------------------------------------------- how many decimals a currency has (matches the app)
create function public.currency_digits(c text) returns int language sql immutable as $$
  select case when c in ('BIF','CLP','DJF','GNF','ISK','JPY','KMF','KRW','PYG','RWF','UGX','UYI','VND','VUV','XAF','XOF','XPF') then 0
              when c in ('BHD','IQD','JOD','KWD','LYD','OMR','TND') then 3 else 2 end $$;

-- ---------------------------------------------------------------- save_expense_v4: v3 plus tags, payers and tighter checks
create function public.save_expense_v4(
  p_id uuid, p_trip uuid, p_description text, p_paid_by uuid, p_amount_cents bigint,
  p_currency text, p_rate numeric, p_amount_trip_cents bigint, p_mode text, p_date date, p_shares jsonb,
  p_category text, p_note text, p_items jsonb, p_ref uuid,
  p_tags text[] default '{}', p_payers jsonb default null
) returns uuid language plpgsql security definer set search_path = public as $$
declare
  eid uuid; total bigint; root uuid; rec uuid; payer uuid := p_paid_by; cur text := upper(p_currency); tc text;
  expected numeric; v_tags text[]; ptotal bigint; npay int;
begin
  perform public.require_email();
  perform public.require_unlocked(p_trip);
  if not is_member(p_trip) then raise exception 'not a member of this trip'; end if;
  if p_ref is not null then
    select id into eid from expenses where trip_id = p_trip and client_ref = p_ref;
    if found then return eid; end if;
  end if;
  if (select count(*) from expenses where created_by = auth.uid() and created_at > now() - interval '1 hour') >= 200 then
    raise exception 'That is a lot of expenses in an hour. Try again a bit later.'; end if;

  -- the numbers
  if p_amount_cents is null or p_amount_cents <= 0 then raise exception 'the amount must be more than zero'; end if;
  if p_amount_trip_cents is null or p_amount_trip_cents <= 0 then raise exception 'the total must be more than zero'; end if;
  if p_rate is null or p_rate <= 0 then raise exception 'the exchange rate must be more than zero'; end if;
  if cur !~ '^[A-Z]{3}$' then raise exception 'currency must be a 3-letter code'; end if;
  select currency into tc from trips where id = p_trip;
  expected := p_amount_cents::numeric / power(10, currency_digits(cur)) * p_rate * power(10, currency_digits(tc));
  if abs(p_amount_trip_cents - expected) > greatest(2, expected * 0.01) then
    raise exception 'the amount, rate and total do not match'; end if;
  if p_mode not in ('equal', 'exact', 'percent', 'shares') then raise exception 'unknown split type'; end if;
  if p_date is not null and (p_date < current_date - 3650 or p_date > current_date + 400) then raise exception 'that date looks wrong'; end if;
  if char_length(trim(coalesce(p_description, ''))) not between 1 and 120 then raise exception 'the title must be 1 to 120 characters'; end if;
  if char_length(coalesce(p_note, '')) > 500 then raise exception 'the note is too long'; end if;

  -- who shares it
  select coalesce(sum((value)::bigint), 0) into total from jsonb_each_text(p_shares);
  if total <> p_amount_trip_cents then raise exception 'shares do not add up to the total'; end if;
  if exists (select 1 from jsonb_each_text(p_shares) where value::bigint < 0) then raise exception 'a share cannot be negative'; end if;
  if exists (select 1 from jsonb_object_keys(p_shares) k
             where not exists (select 1 from members where id = k::uuid and trip_id = p_trip)) then
    raise exception 'a share belongs to someone outside this trip'; end if;

  -- who paid: one person, or several who together paid the total
  if p_payers is not null and jsonb_typeof(p_payers) = 'object' then
    select count(*), coalesce(sum(value::bigint), 0) into npay, ptotal from jsonb_each_text(p_payers);
    if npay > 8 then raise exception 'at most 8 people can pay one expense'; end if;
    if ptotal <> p_amount_trip_cents then raise exception 'what the payers paid does not add up to the total'; end if;
    if exists (select 1 from jsonb_each_text(p_payers) where value::bigint <= 0) then raise exception 'each payer must have paid something'; end if;
    if exists (select 1 from jsonb_object_keys(p_payers) k where not exists (select 1 from members where id = k::uuid and trip_id = p_trip)) then
      raise exception 'a payer is not in this trip'; end if;
    select k::uuid into payer from jsonb_each_text(p_payers) as t(k, v) order by v::bigint desc, k limit 1; -- the biggest payer stays the "main" one
  else
    npay := 1;
    if not exists (select 1 from members where id = p_paid_by and trip_id = p_trip) then raise exception 'payer is not in this trip'; end if;
  end if;

  -- tags: up to 5, short, no blanks or repeats
  select coalesce(array_agg(t order by ord), '{}') into v_tags from (
    select left(trim(x), 30) t, min(ord) ord from unnest(coalesce(p_tags, '{}')) with ordinality as u(x, ord)
    where trim(x) <> '' group by left(trim(x), 30) order by min(ord) limit 5) s;

  if p_id is not null then
    update expenses set deleted_at = now() where id = p_id and trip_id = p_trip and deleted_at is null
      returning coalesce(root_id, id), recurring_id into root, rec;
    if not found then raise exception 'expense not found'; end if;
  end if;
  insert into expenses(trip_id, description, paid_by, amount_cents, currency, rate, amount_trip_cents,
                       split_mode, spent_on, category, note, items, root_id, recurring_id, client_ref, tags)
  values (p_trip, trim(p_description), payer, p_amount_cents, cur, p_rate, p_amount_trip_cents,
          p_mode, coalesce(p_date, current_date), coalesce(p_category, 'other'), nullif(trim(p_note), ''), p_items, root, rec, p_ref, v_tags)
  returning id into eid;
  insert into expense_shares(expense_id, member_id, cents)
    select eid, k::uuid, v::bigint from jsonb_each_text(p_shares) as t(k, v);
  if npay > 1 then
    insert into expense_payers(expense_id, member_id, cents)
      select eid, k::uuid, v::bigint from jsonb_each_text(p_payers) as t(k, v);
  end if;
  return eid;
end $$;
revoke all on function public.save_expense_v4 from public, anon;
grant execute on function public.save_expense_v4 to authenticated;

-- v3 stays so expenses queued on a phone before this update still go through; it now gets the same checks.
create or replace function public.save_expense_v3(
  p_id uuid, p_trip uuid, p_description text, p_paid_by uuid, p_amount_cents bigint,
  p_currency text, p_rate numeric, p_amount_trip_cents bigint, p_mode text, p_date date, p_shares jsonb,
  p_category text, p_note text, p_items jsonb, p_ref uuid
) returns uuid language plpgsql security definer set search_path = public as $$
begin
  return public.save_expense_v4(p_id, p_trip, p_description, p_paid_by, p_amount_cents, p_currency, p_rate, p_amount_trip_cents,
                                p_mode, p_date, p_shares, p_category, p_note, p_items, p_ref, '{}', null);
end $$;

-- ---------------------------------------------------------------- trips: sensible sizes and a daily limit
create or replace function public.create_trip(trip_name text, trip_currency text, my_name text) returns text
language plpgsql security definer set search_path = public as $$
declare t trips;
begin
  perform public.require_email();
  if auth.uid() is null then raise exception 'not signed in'; end if;
  if char_length(trim(coalesce(trip_name, ''))) not between 1 and 80 then raise exception 'the trip name must be 1 to 80 characters'; end if;
  if char_length(trim(coalesce(my_name, ''))) not between 1 and 40 then raise exception 'your name must be 1 to 40 characters'; end if;
  if upper(trip_currency) !~ '^[A-Z]{3}$' then raise exception 'currency must be a 3-letter code'; end if;
  if (select count(*) from trips where owner_user = auth.uid() and created_at > now() - interval '1 day') >= 10 then
    raise exception 'You have started a lot of trips today. Try again tomorrow.'; end if;
  insert into trips(name, currency, owner_user) values (trim(trip_name), upper(trip_currency), auth.uid()) returning * into t;
  insert into members(trip_id, user_id, name) values (t.id, auth.uid(), trim(my_name));
  return t.invite_code;
end $$;

-- ---------------------------------------------------------------- payments: no double-recording, no nonsense
alter table public.settlements add column client_ref uuid;
create unique index settlements_client_ref_idx on public.settlements (trip_id, client_ref) where client_ref is not null;

drop function public.record_settlement(uuid, uuid, uuid, bigint);
create function public.record_settlement(p_trip uuid, p_from uuid, p_to uuid, p_cents bigint, p_ref uuid default null) returns uuid
language plpgsql security definer set search_path = public as $$
declare sid uuid;
begin
  perform public.require_email();
  perform public.require_unlocked(p_trip);
  if not is_member(p_trip) then raise exception 'not a member of this trip'; end if;
  if p_ref is not null then
    select id into sid from settlements where trip_id = p_trip and client_ref = p_ref;
    if found then return sid; end if;
  end if;
  if p_cents is null or p_cents <= 0 then raise exception 'a payment must be more than zero'; end if;
  if p_from = p_to then raise exception 'a payment needs two different people'; end if;
  if (select count(*) from members where trip_id = p_trip and id in (p_from, p_to)) <> 2 then
    raise exception 'both people must be in this trip'; end if;
  insert into settlements(trip_id, from_member, to_member, cents, client_ref) values (p_trip, p_from, p_to, p_cents, p_ref)
    returning id into sid;
  return sid;
end $$;
revoke execute on function public.record_settlement(uuid, uuid, uuid, bigint, uuid) from public, anon;
grant execute on function public.record_settlement(uuid, uuid, uuid, bigint, uuid) to authenticated;

-- ---------------------------------------------------------------- home page: what you're owed or owe in each trip, in one call
create function public.my_trip_balances() returns table (trip_id uuid, cents bigint)
language sql stable security definer set search_path = public as $$
  select m.trip_id,
    coalesce((select sum(case when exists (select 1 from expense_payers p where p.expense_id = e.id)
                              then coalesce((select p.cents from expense_payers p where p.expense_id = e.id and p.member_id = m.id), 0)
                              when e.paid_by = m.id then e.amount_trip_cents else 0 end)
              from expenses e where e.trip_id = m.trip_id and e.deleted_at is null), 0)
    - coalesce((select sum(s.cents) from expense_shares s join expenses e on e.id = s.expense_id
                where e.trip_id = m.trip_id and e.deleted_at is null and s.member_id = m.id), 0)
    + coalesce((select sum(x.cents) from settlements x where x.trip_id = m.trip_id and x.undone_at is null and x.from_member = m.id), 0)
    - coalesce((select sum(x.cents) from settlements x where x.trip_id = m.trip_id and x.undone_at is null and x.to_member = m.id), 0)
  from members m where m.user_id = (select auth.uid()) and m.removed_at is null;
$$;
revoke execute on function public.my_trip_balances() from public, anon;
grant execute on function public.my_trip_balances() to authenticated;

-- ---------------------------------------------------------------- a tiny error log (no outside service)
create table public.client_errors (
  id bigint generated always as identity primary key,
  created_at timestamptz not null default now(),
  user_id uuid not null default auth.uid(),
  message text not null check (char_length(message) <= 500),
  detail text check (char_length(detail) <= 2000),
  page text check (char_length(page) <= 200),
  agent text check (char_length(agent) <= 200)
);
create index client_errors_created_idx on public.client_errors (created_at);
alter table public.client_errors enable row level security; -- no policies: nobody reads it from the app; look at it in the Supabase dashboard

create function public.report_error(p_message text, p_detail text, p_page text, p_agent text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then return; end if;
  if (select count(*) from client_errors where user_id = auth.uid() and created_at > now() - interval '1 hour') >= 20 then return; end if;
  insert into client_errors(user_id, message, detail, page, agent)
  values (auth.uid(), left(coalesce(p_message, ''), 500), left(p_detail, 2000), left(p_page, 200), left(p_agent, 200));
  delete from client_errors where created_at < now() - interval '30 days'; -- keep a month
end $$;
revoke execute on function public.report_error(text, text, text, text) from public;
grant execute on function public.report_error(text, text, text, text) to authenticated;
