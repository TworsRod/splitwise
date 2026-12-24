-- 0030: database side of the December 2026 improvements.
-- Run once in the SQL editor. It is one transaction: if anything fails, nothing changes.
begin;

-- ============ 1. which database version this is, so the app can say when a file has not been run
create function public.schema_version() returns integer language sql immutable as $$ select 30 $$;
revoke execute on function public.schema_version() from public, anon;
grant execute on function public.schema_version() to authenticated;

-- ============ 2. one exchange rate for the whole trip: home currency for 1 unit of the destination currency
alter table public.trips add column local_rate numeric check (local_rate > 0 and local_rate < 1e9);

create function public.set_local_rate(p_trip uuid, p_rate numeric) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  perform public.require_email();
  perform public.require_unlocked(p_trip);
  if not is_member(p_trip) then raise exception 'not a member of this trip'; end if;
  if p_rate is not null and not (p_rate > 0 and p_rate < 1e9) then raise exception 'that rate does not look right'; end if;
  if p_rate is not null and (select local_currency from trips where id = p_trip) is null then
    raise exception 'pick a destination currency first'; end if;
  update trips set local_rate = p_rate where id = p_trip;
end $$;
revoke execute on function public.set_local_rate(uuid, numeric) from public, anon;
grant execute on function public.set_local_rate(uuid, numeric) to authenticated;

-- a different destination or home currency makes the old rate wrong, so it is dropped
create or replace function public.set_local_currency(p_trip uuid, p_currency text) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare c text := nullif(upper(trim(p_currency)), '');
begin
  perform public.require_email();
  perform public.require_unlocked(p_trip);
  if not is_member(p_trip) then raise exception 'not a member of this trip'; end if;
  update trips set local_currency = c, local_rate = case when local_currency = c then local_rate end where id = p_trip;
end $$;

create or replace function public.update_trip(p_trip uuid, p_name text, p_currency text) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  perform public.require_email();
  perform public.require_unlocked(p_trip);
  if not is_owner(p_trip) then raise exception 'only the person who created the trip can change this'; end if;
  if upper(p_currency) <> (select currency from trips where id = p_trip) then
    if exists (select 1 from expenses where trip_id = p_trip and deleted_at is null)
       or exists (select 1 from settlements where trip_id = p_trip and undone_at is null) then
      raise exception 'the home currency can only change before any expenses or payments are added';
    end if;
    update recurring_expenses set stopped_at = now() where trip_id = p_trip and stopped_at is null;
    update trips set budget_cents = null, local_rate = null, currency_changed_at = now() where id = p_trip;
  end if;
  update trips set name = trim(p_name), currency = upper(p_currency) where id = p_trip;
end $$;

-- ============ 3. who removed an expense
alter table public.expenses add column deleted_by uuid;
create function public.stamp_deleted_by() returns trigger language plpgsql set search_path = public, pg_temp as $$
begin
  if new.deleted_at is distinct from old.deleted_at then
    new.deleted_by := case when new.deleted_at is not null then auth.uid() end;
  end if;
  return new;
end $$;
revoke execute on function public.stamp_deleted_by() from public, anon, authenticated;
create trigger expenses_deleted_by before update of deleted_at on public.expenses
  for each row execute function public.stamp_deleted_by();

-- ============ 4. change a repeating expense for all future repeats, copying one of its (already checked) expenses
create function public.update_recurring(p_recurring uuid, p_expense uuid, p_frequency text default null) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare r recurring_expenses; e expenses; f text; nxt date; today date := (now() at time zone 'Asia/Singapore')::date;
begin
  perform public.require_email();
  select * into r from recurring_expenses where id = p_recurring and stopped_at is null for update;
  if not found or not is_member(r.trip_id) then raise exception 'that repeat has stopped or is not in your trip'; end if;
  perform public.require_unlocked(r.trip_id);
  select * into e from expenses where id = p_expense and trip_id = r.trip_id and deleted_at is null;
  if not found then raise exception 'expense not found'; end if;
  if exists (select 1 from members m where m.trip_id = e.trip_id and m.removed_at is not null and (m.id = e.paid_by
      or exists (select 1 from expense_shares s where s.expense_id = e.id and s.member_id = m.id)
      or exists (select 1 from expense_payers p where p.expense_id = e.id and p.member_id = m.id))) then
    raise exception 'someone on this expense has left the trip, so it can''t repeat'; end if;
  f := coalesce(p_frequency, r.frequency);
  if f not in ('daily', 'weekly', 'monthly') then raise exception 'unknown repeat'; end if;
  update recurring_expenses set description = e.description, paid_by = e.paid_by, amount_cents = e.amount_cents,
    currency = e.currency, rate = e.rate, amount_trip_cents = e.amount_trip_cents, category = e.category, note = e.note,
    split_mode = e.split_mode, items = e.items, tags = e.tags,
    shares = (select jsonb_object_agg(member_id, cents) from expense_shares where expense_id = e.id),
    payers = (select jsonb_object_agg(member_id, cents) from expense_payers where expense_id = e.id)
  where id = r.id;
  if f <> r.frequency then -- a new pace counts from this expense, and never fills in the past
    nxt := public.repeat_next(e.spent_on, e.spent_on, f);
    while nxt < today loop nxt := public.repeat_next(e.spent_on, nxt, f); end loop;
    update recurring_expenses set frequency = f, start_on = e.spent_on, next_on = nxt,
      stopped_at = case when ends_on is not null and nxt > ends_on then now() end
    where id = r.id;
  end if;
end $$;
revoke execute on function public.update_recurring(uuid, uuid, text) from public, anon;
grant execute on function public.update_recurring(uuid, uuid, text) to authenticated;

-- ============ 5. everyone's balance, added up here (the same formula that guards removing someone)
create function public.trip_balances(p_trip uuid) returns jsonb
language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce(jsonb_object_agg(m.id, public.member_balance(p_trip, m.id)), '{}'::jsonb)
  from members m where m.trip_id = p_trip and public.is_member(p_trip)
$$;
revoke execute on function public.trip_balances(uuid) from public, anon;
grant execute on function public.trip_balances(uuid) to authenticated;

-- ============ 6. only this database may ask the notify function to send
create table public.notify_secret (
  id integer primary key default 1 check (id = 1),
  secret text not null default encode(extensions.gen_random_bytes(24), 'hex')
);
alter table public.notify_secret enable row level security; -- no policies: the trigger and the function's own key only
revoke all on public.notify_secret from anon, authenticated;
grant select on public.notify_secret to service_role; -- the notify function; newer projects don't grant this by themselves
insert into public.notify_secret (id) values (1);

create or replace function public.ping_notify() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
declare skip boolean := false;
begin
  if tg_table_name = 'expenses' then
    skip := (to_jsonb(new) ->> 'root_id') is not null or (to_jsonb(new) ->> 'recurring_id') is not null;
  end if;
  if skip then return new; end if;
  perform net.http_post(
    url := 'https://mugpacekqzfqrlgizufl.supabase.co/functions/v1/notify',
    headers := jsonb_build_object('Content-Type', 'application/json',
                                  'x-notify-secret', coalesce((select secret from notify_secret where id = 1), '')),
    body := jsonb_build_object('kind', tg_table_name, 'id', new.id));
  return new;
end $$;

-- ============ 7. receipt photos: at most 100 MB a trip (on top of 60 uploads a day each)
create or replace function public.receipt_upload_ok(p_name text) returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select p_name ~ '^[0-9a-f-]{36}/[0-9a-f-]{36}\.(jpg|jpeg|png|webp)$'
    and not exists (select 1 from public.trips where id::text = split_part(p_name, '/', 1) and locked_at is not null)
    and (select count(*) from storage.objects where bucket_id = 'receipts' and owner_id = (select auth.uid())::text
         and created_at > now() - interval '1 day') < 60
    and (select coalesce(sum((metadata ->> 'size')::bigint), 0) from storage.objects
         where bucket_id = 'receipts' and name like split_part(p_name, '/', 1) || '/%') < 104857600
$$;

-- ============ 8. the Drive backup: no invite codes in the file, recent app errors for the email, and the photo list
create function public.backup_secret_ok(p_secret text) returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select length(coalesce(p_secret, '')) >= 32
    and exists (select 1 from backup_keys where hash = encode(sha256(convert_to(p_secret, 'utf8')), 'hex'))
$$;
revoke execute on function public.backup_secret_ok(text) from public, anon, authenticated;

create or replace function public.export_backup(p_secret text) returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  if not public.backup_secret_ok(p_secret) then raise exception 'not allowed'; end if;
  return jsonb_build_object(
    'exported_at', now(), 'app', 'trip-expenses-server-backup',
    'trips', (select coalesce(jsonb_agg(to_jsonb(t) - 'invite_code'), '[]') from trips t),
    'members', (select coalesce(jsonb_agg(to_jsonb(m)), '[]') from members m),
    'expenses', (select coalesce(jsonb_agg(to_jsonb(e)
        || jsonb_build_object(
             'expense_shares', (select coalesce(jsonb_agg(jsonb_build_object('member_id', s.member_id, 'cents', s.cents)), '[]') from expense_shares s where s.expense_id = e.id),
             'expense_payers', (select coalesce(jsonb_agg(jsonb_build_object('member_id', p.member_id, 'cents', p.cents)), '[]') from expense_payers p where p.expense_id = e.id))), '[]') from expenses e),
    'settlements', (select coalesce(jsonb_agg(to_jsonb(x)), '[]') from settlements x),
    'comments', (select coalesce(jsonb_agg(to_jsonb(c)), '[]') from expense_comments c),
    'recurring', (select coalesce(jsonb_agg(to_jsonb(r)), '[]') from recurring_expenses r),
    'errors', (select coalesce(jsonb_agg(to_jsonb(q) order by q.at), '[]') from
        (select created_at as at, message, page from client_errors where created_at > now() - interval '7 days'
         order by created_at desc limit 100) q));
end $$;

-- the photo-backup edge function (supabase/functions/backup-photos) asks which photos exist
create function public.backup_photos(p_secret text) returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  if not public.backup_secret_ok(p_secret) then raise exception 'not allowed'; end if;
  return (select coalesce(jsonb_agg(name order by name), '[]') from storage.objects where bucket_id = 'receipts');
end $$;
revoke execute on function public.backup_photos(text) from public, anon, authenticated;
grant execute on function public.backup_photos(text) to service_role;

commit;
