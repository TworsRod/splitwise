-- 0029: fixes from the December 2026 audit (security holes and money bugs in the database).
-- Run once in the SQL editor. It is one transaction: if anything fails, nothing changes.
begin;

-- ============ helpers (internal only)

-- what a person is owed (+) or owes (-) in a trip, counting several payers the same way the app and my_trip_balances() do
create function public.member_balance(p_trip uuid, p_member uuid) returns bigint
language sql stable security definer set search_path = public as $$
  select coalesce((select sum(case when exists (select 1 from expense_payers p where p.expense_id = e.id)
                                   then coalesce((select p.cents from expense_payers p where p.expense_id = e.id and p.member_id = p_member), 0)
                                   when e.paid_by = p_member then e.amount_trip_cents else 0 end)
                   from expenses e where e.trip_id = p_trip and e.deleted_at is null), 0)
       - coalesce((select sum(s.cents) from expense_shares s join expenses e on e.id = s.expense_id
                   where e.trip_id = p_trip and e.deleted_at is null and s.member_id = p_member), 0)
       + coalesce((select sum(cents) from settlements where trip_id = p_trip and undone_at is null and from_member = p_member), 0)
       - coalesce((select sum(cents) from settlements where trip_id = p_trip and undone_at is null and to_member = p_member), 0)
$$;

-- the next date of a repeat; monthly ones keep their day of the month (31 Jan, 28 Feb, 31 Mar)
create function public.repeat_next(p_start date, p_from date, p_frequency text) returns date
language sql immutable as $$
  select case p_frequency
    when 'daily' then p_from + 1
    when 'weekly' then p_from + 7
    else (p_start + make_interval(months => ((extract(year from p_from) - extract(year from p_start)) * 12
                                             + extract(month from p_from) - extract(month from p_start))::int + 1))::date
  end
$$;

alter table public.recurring_expenses
  add column start_on date,
  add column split_mode text,
  add column items jsonb,
  add column tags text[],
  add column payers jsonb,
  add column source_root uuid;

-- after a lock or archive, repeating expenses carry on from today instead of filling in the gap
create function public.skip_missed_repeats(p_trip uuid) returns void
language plpgsql security definer set search_path = public as $$
declare r recurring_expenses; today date := (now() at time zone 'Asia/Singapore')::date;
begin
  for r in select * from recurring_expenses where trip_id = p_trip and stopped_at is null and next_on < today loop
    while r.next_on < today loop
      r.next_on := public.repeat_next(coalesce(r.start_on, r.next_on), r.next_on, r.frequency);
    end loop;
    update recurring_expenses set next_on = r.next_on,
      stopped_at = case when r.ends_on is not null and r.next_on > r.ends_on then now() end
    where id = r.id;
  end loop;
end $$;

revoke execute on function public.member_balance(uuid, uuid), public.repeat_next(date, date, text), public.skip_missed_repeats(uuid)
  from public, anon, authenticated;

-- ============ 1. notifications: email sign-in, real push services only, at most 10 phones per account
alter table public.push_subs add constraint push_subs_sane check (
  endpoint ~ '^https://((fcm|android)\.googleapis\.com|jmt[0-9]+\.google\.com|([a-z0-9-]+\.)*(push\.apple\.com|push\.services\.mozilla\.com|notify\.windows\.com))/'
  and length(endpoint) <= 2000 and length(p256dh) <= 200 and length(auth) <= 100) not valid;

create or replace function public.save_push_sub(p_endpoint text, p_p256dh text, p_auth text) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform public.require_email();
  insert into push_subs (endpoint, user_id, p256dh, auth) values (p_endpoint, auth.uid(), p_p256dh, p_auth)
  on conflict (endpoint) do update set user_id = auth.uid(), p256dh = p_p256dh, auth = p_auth, off = false;
  delete from push_subs where user_id = auth.uid() and endpoint not in
    (select endpoint from push_subs where user_id = auth.uid() order by (endpoint = p_endpoint) desc, created_at desc limit 10);
end $$;

-- ============ 2. error log: at most 1000 rows, whoever sends them
create or replace function public.report_error(p_message text, p_detail text, p_page text, p_agent text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then return; end if;
  if (select count(*) from client_errors where user_id = auth.uid() and created_at > now() - interval '1 hour') >= 20 then return; end if;
  insert into client_errors(user_id, message, detail, page, agent)
  values (auth.uid(), left(coalesce(p_message, ''), 500), left(p_detail, 2000), left(p_page, 200), left(p_agent, 200));
  delete from client_errors where created_at < now() - interval '30 days'
    or id <= currval(pg_get_serial_sequence('public.client_errors', 'id')) - 1000;
end $$;

-- ============ 3. joining and removing
-- members can open their own link on a locked trip; only joining is blocked
create or replace function public.join_trip_as(code text, my_name text, claim uuid default null) returns uuid
language plpgsql security definer set search_path = public as $$
declare t trips;
begin
  perform public.require_email();
  select * into t from trips where invite_code = code;
  if not found then raise exception 'invalid invite'; end if;
  if exists (select 1 from members where trip_id = t.id and user_id = auth.uid() and removed_at is null) then return t.id; end if;
  perform public.require_unlocked(t.id);
  update members set removed_at = null where trip_id = t.id and user_id = auth.uid();  -- rejoining via the link
  if found then return t.id; end if;
  if claim is not null then
    update members set user_id = auth.uid(), is_placeholder = false
    where id = claim and trip_id = t.id and is_placeholder and removed_at is null;
    if not found then raise exception 'that name was already taken'; end if;
  else
    insert into members(trip_id, user_id, name) values (t.id, auth.uid(), trim(my_name));
  end if;
  return t.id;
end $$;

-- removing someone also stops their repeating expenses, and kills the invite link they may still hold
create or replace function public.remove_member(p_member uuid) returns void
language plpgsql security definer set search_path = public as $$
declare tid uuid; uid uuid; ph boolean;
begin
  perform public.require_email();
  perform public.require_unlocked((select trip_id from members where id = p_member));
  select trip_id, user_id, is_placeholder into tid, uid, ph from members where id = p_member and removed_at is null;
  if tid is null or not is_member(tid) then raise exception 'could not remove'; end if;
  if uid <> auth.uid() and not is_owner(tid) then raise exception 'only the trip creator can remove other people'; end if;
  if public.member_balance(tid, p_member) <> 0 then raise exception 'they still have an unsettled balance; settle up first'; end if;
  update members set removed_at = now() where id = p_member;
  update recurring_expenses set stopped_at = now() where trip_id = tid and stopped_at is null
    and (paid_by = p_member or shares ? p_member::text or coalesce(payers, '{}'::jsonb) ? p_member::text);
  if uid <> auth.uid() and not ph then
    update trips set invite_code = encode(extensions.gen_random_bytes(9), 'hex') where id = tid;
  end if;
end $$;

-- ============ 4. ownership passes on when the owner leaves; someone who joins later can never inherit it
create or replace function public.is_owner(t uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select is_member(t) and (select owner_user from trips where id = t) = auth.uid();
$$;

create function public.hand_over_trip() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  update trips set owner_user = coalesce((select user_id from members where trip_id = old.trip_id and id <> old.id
      and removed_at is null and not is_placeholder order by created_at, id limit 1), owner_user)
  where id = old.trip_id and owner_user = old.user_id;
  return new;
end $$;
revoke execute on function public.hand_over_trip() from public, anon, authenticated;
create trigger members_hand_over after update of removed_at on public.members
  for each row when (old.removed_at is null and new.removed_at is not null) execute function public.hand_over_trip();

-- trips whose owner already left
update public.trips t set owner_user = coalesce((select user_id from public.members m where m.trip_id = t.id
    and m.removed_at is null and not m.is_placeholder order by m.created_at, m.id limit 1), t.owner_user)
where not exists (select 1 from public.members m where m.trip_id = t.id and m.user_id = t.owner_user and m.removed_at is null);

-- repeats that already charge someone who was removed stop too
update public.recurring_expenses r set stopped_at = now() from public.members x
where x.removed_at is not null and x.trip_id = r.trip_id and r.stopped_at is null
  and (r.paid_by = x.id or r.shares ? x.id::text or coalesce(r.payers, '{}'::jsonb) ? x.id::text);

-- ============ 5. locked trips and removed people
create or replace function public.add_comment(p_trip uuid, p_root uuid, p_body text) returns uuid
language plpgsql security definer set search_path = public as $$
declare me uuid; cid uuid;
begin
  perform public.require_email();
  perform public.require_unlocked(p_trip);
  select id into me from members where trip_id = p_trip and user_id = auth.uid() and removed_at is null;
  if me is null then raise exception 'not a member of this trip'; end if;
  if not exists (select 1 from expenses where trip_id = p_trip and coalesce(root_id, id) = p_root) then
    raise exception 'expense not found'; end if;
  insert into expense_comments(trip_id, root_id, member_id, body) values (p_trip, p_root, me, trim(p_body))
    returning id into cid;
  return cid;
end $$;

create or replace function public.remove_comment(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform public.require_email();
  perform public.require_unlocked((select trip_id from expense_comments where id = p_id));
  update expense_comments c set removed_at = now()
  where c.id = p_id and c.removed_at is null and is_member(c.trip_id)
    and c.member_id in (select id from members where user_id = auth.uid());
end $$;

create or replace function public.set_my_paynow(p_trip uuid, p_value text) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform public.require_email();
  perform public.require_unlocked(p_trip);
  update members set paynow = nullif(trim(p_value), '') where trip_id = p_trip and user_id = auth.uid() and removed_at is null;
end $$;

-- nobody can put a name back on a removed or "forgotten" person
create or replace function public.rename_member(p_member uuid, p_name text) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform public.require_email();
  perform public.require_unlocked((select trip_id from members where id = p_member));
  update members m set name = trim(p_name)
  where m.id = p_member and m.removed_at is null and is_member(m.trip_id) and char_length(trim(p_name)) between 1 and 40
    and (m.user_id = auth.uid() or m.is_placeholder or is_owner(m.trip_id));
  if not found then raise exception 'could not rename'; end if;
end $$;

-- "Delete my data" now covers trips already left, this account's devices and error reports
create or replace function public.forget_me() returns void
language plpgsql security definer set search_path = public as $$
declare m members;
begin
  for m in select * from members where user_id = auth.uid() and removed_at is null loop
    if public.member_balance(m.trip_id, m.id) <> 0 then
      raise exception 'settle up in "%" first', (select name from trips where id = m.trip_id); end if;
  end loop;
  update recurring_expenses r set stopped_at = now() from members x
  where x.user_id = auth.uid() and x.trip_id = r.trip_id and r.stopped_at is null
    and (r.paid_by = x.id or r.shares ? x.id::text or coalesce(r.payers, '{}'::jsonb) ? x.id::text);
  delete from push_subs where user_id = auth.uid();
  delete from client_errors where user_id = auth.uid();
  update members set name = 'Former member', paynow = null, removed_at = coalesce(removed_at, now()), is_placeholder = true,
                     user_id = gen_random_uuid()
  where user_id = auth.uid();
end $$;

-- locking counts several payers properly; unlocking or restoring a trip doesn't fill in the repeats it missed
create or replace function public.set_locked(p_trip uuid, p_locked boolean) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform public.require_email();
  if not is_owner(p_trip) then raise exception 'Only the trip creator can lock or unlock it'; end if;
  if p_locked and exists (select 1 from members where trip_id = p_trip and public.member_balance(p_trip, id) <> 0) then
    raise exception 'Everyone needs to be settled up before you can lock the trip'; end if;
  update trips set locked_at = case when p_locked then now() else null end where id = p_trip;
  if not p_locked then perform public.skip_missed_repeats(p_trip); end if;
end $$;

create or replace function public.set_archived(p_trip uuid, p_archived boolean) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform public.require_email();
  perform public.require_unlocked(p_trip);
  if not is_owner(p_trip) then raise exception 'only the person who created the trip can do this'; end if;
  update trips set archived_at = case when p_archived then now() else null end where id = p_trip;
  if not p_archived then perform public.skip_missed_repeats(p_trip); end if;
end $$;

-- ============ 6. saving, deleting and restoring expenses
-- changes from 0020: a person who left can't be added; an edit keeps the receipt photos; 500 an hour (restoring a trip needs it)
create or replace function public.save_expense_v4(
  p_id uuid, p_trip uuid, p_description text, p_paid_by uuid, p_amount_cents bigint,
  p_currency text, p_rate numeric, p_amount_trip_cents bigint, p_mode text, p_date date, p_shares jsonb,
  p_category text, p_note text, p_items jsonb, p_ref uuid,
  p_tags text[] default '{}', p_payers jsonb default null
) returns uuid language plpgsql security definer set search_path = public as $$
declare
  eid uuid; total bigint; root uuid; rec uuid; payer uuid := p_paid_by; cur text := upper(p_currency); tc text;
  expected numeric; v_tags text[]; ptotal bigint; npay int; photo text; photos text[]; left_name text;
begin
  perform public.require_email();
  perform public.require_unlocked(p_trip);
  if not is_member(p_trip) then raise exception 'not a member of this trip'; end if;
  if p_ref is not null then
    select id into eid from expenses where trip_id = p_trip and client_ref = p_ref;
    if found then return eid; end if;
  end if;
  if (select count(*) from expenses where created_by = auth.uid() and created_at > now() - interval '1 hour') >= 500 then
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

  -- someone who has left can stay on an expense they were already part of, but can't be added to one
  select m.name into left_name from members m
  where m.trip_id = p_trip and m.removed_at is not null
    and m.id in (select k::uuid from jsonb_object_keys(p_shares) k
                 union select k::uuid from jsonb_object_keys(case when jsonb_typeof(p_payers) = 'object' then p_payers else '{}'::jsonb end) k
                 union select payer)
    and not exists (select 1 from expenses o where o.id = p_id and (o.paid_by = m.id
        or exists (select 1 from expense_shares s where s.expense_id = o.id and s.member_id = m.id)
        or exists (select 1 from expense_payers p where p.expense_id = o.id and p.member_id = m.id)))
  limit 1;
  if found then raise exception '% has left this trip, so they can''t be added', left_name; end if;

  -- tags: up to 5, short, no blanks or repeats
  select coalesce(array_agg(t order by ord), '{}') into v_tags from (
    select left(trim(x), 30) t, min(ord) ord from unnest(coalesce(p_tags, '{}')) with ordinality as u(x, ord)
    where trim(x) <> '' group by left(trim(x), 30) order by min(ord) limit 5) s;

  if p_id is not null then
    update expenses set deleted_at = now() where id = p_id and trip_id = p_trip and deleted_at is null
      returning coalesce(root_id, id), recurring_id, receipt_path, receipt_paths into root, rec, photo, photos;
    if not found then raise exception 'someone else changed or deleted this expense; reload and try again'; end if;
  end if;
  insert into expenses(trip_id, description, paid_by, amount_cents, currency, rate, amount_trip_cents,
                       split_mode, spent_on, category, note, items, root_id, recurring_id, client_ref, tags, receipt_path, receipt_paths)
  values (p_trip, trim(p_description), payer, p_amount_cents, cur, p_rate, p_amount_trip_cents,
          p_mode, coalesce(p_date, current_date), coalesce(p_category, 'other'), nullif(trim(p_note), ''), p_items, root, rec, p_ref, v_tags,
          photo, coalesce(photos, '{}'))
  returning id into eid;
  insert into expense_shares(expense_id, member_id, cents)
    select eid, k::uuid, v::bigint from jsonb_each_text(p_shares) as t(k, v);
  if npay > 1 then
    insert into expense_payers(expense_id, member_id, cents)
      select eid, k::uuid, v::bigint from jsonb_each_text(p_payers) as t(k, v);
  end if;
  return eid;
end $$;

-- deleting an old version says so instead of pretending; deleting the expense you set to repeat also stops the repeat
create or replace function public.delete_expense(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare e expenses;
begin
  perform public.require_email();
  perform public.require_unlocked((select trip_id from expenses where id = p_id));
  update expenses set deleted_at = now() where id = p_id and deleted_at is null and is_member(trip_id) returning * into e;
  if found then
    update recurring_expenses set stopped_at = e.deleted_at where source_root = coalesce(e.root_id, e.id) and stopped_at is null;
  elsif exists (select 1 from expenses o join expenses n on n.trip_id = o.trip_id and coalesce(n.root_id, n.id) = coalesce(o.root_id, o.id)
                where o.id = p_id and n.deleted_at is null and is_member(o.trip_id)) then
    raise exception 'someone else changed this expense; reload and try again';
  end if;
end $$;

alter table public.trips add column currency_changed_at timestamptz;

create or replace function public.restore_expense(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare e expenses;
begin
  perform public.require_email();
  perform public.require_unlocked((select trip_id from expenses where id = p_id));
  select * into e from expenses where id = p_id and deleted_at is not null;
  if not found or not is_member(e.trip_id) then raise exception 'expense not found'; end if;
  perform 1 from trips where id = e.trip_id for update; -- two versions restored at the same moment must not both count
  if exists (select 1 from expenses x where x.trip_id = e.trip_id and x.deleted_at is null
             and coalesce(x.root_id, x.id) = coalesce(e.root_id, e.id)) then
    raise exception 'a newer version of this expense already exists'; end if;
  if e.deleted_at < (select currency_changed_at from trips where id = e.trip_id) then
    raise exception 'this was deleted before the trip changed currency; add it again'; end if;
  update expenses set deleted_at = null where id = p_id;
  update recurring_expenses set stopped_at = null where source_root = coalesce(e.root_id, e.id) and stopped_at = e.deleted_at;
end $$;

-- ============ 7. repeating expenses: one per expense, 20 per trip, keep payers, split, items and tags
create or replace function public.make_recurring(p_expense uuid, p_frequency text, p_ends date) returns uuid
language plpgsql security definer set search_path = public as $$
declare e expenses; rid uuid; nxt date; today date := (now() at time zone 'Asia/Singapore')::date;
begin
  perform public.require_email();
  perform public.require_unlocked((select trip_id from expenses where id = p_expense));
  select * into e from expenses where id = p_expense and deleted_at is null;
  if not found or not is_member(e.trip_id) then raise exception 'expense not found'; end if;
  perform 1 from trips where id = e.trip_id for update; -- a double tap must not start two
  if exists (select 1 from recurring_expenses where id = e.recurring_id and stopped_at is null) then
    raise exception 'this expense already repeats'; end if;
  if exists (select 1 from members m where m.trip_id = e.trip_id and m.removed_at is not null and (m.id = e.paid_by
      or exists (select 1 from expense_shares s where s.expense_id = e.id and s.member_id = m.id)
      or exists (select 1 from expense_payers p where p.expense_id = e.id and p.member_id = m.id))) then
    raise exception 'someone on this expense has left the trip, so it can''t repeat'; end if;
  if (select count(*) from recurring_expenses where trip_id = e.trip_id and stopped_at is null) >= 20 then
    raise exception 'at most 20 repeating expenses per trip'; end if;
  nxt := public.repeat_next(e.spent_on, e.spent_on, p_frequency);
  if nxt < today - 92 then raise exception 'that expense is too old to repeat'; end if;
  insert into recurring_expenses(trip_id, description, paid_by, amount_cents, currency, rate, amount_trip_cents,
                                 category, note, shares, frequency, next_on, ends_on, start_on, split_mode, items, tags, payers, source_root)
  select e.trip_id, e.description, e.paid_by, e.amount_cents, e.currency, e.rate, e.amount_trip_cents, e.category, e.note,
         (select jsonb_object_agg(member_id, cents) from expense_shares where expense_id = e.id), p_frequency, nxt, p_ends,
         e.spent_on, e.split_mode, e.items, e.tags,
         (select jsonb_object_agg(member_id, cents) from expense_payers where expense_id = e.id), coalesce(e.root_id, e.id)
  returning id into rid;
  update expenses set recurring_id = rid where id = e.id;
  return rid;
end $$;

create or replace function public.catch_up_recurring(p_trip uuid) returns integer
language plpgsql security definer set search_path = public as $$
declare r recurring_expenses; made int := 0; guard int; eid uuid; today date := (now() at time zone 'Asia/Singapore')::date;
begin
  perform public.require_email();
  perform public.require_unlocked(p_trip);
  if not is_member(p_trip) then return 0; end if;
  if exists (select 1 from trips where id = p_trip and archived_at is not null) then return 0; end if;
  for r in select * from recurring_expenses where trip_id = p_trip and stopped_at is null and next_on <= today
           for update skip locked loop
    guard := 0;
    while r.next_on <= today and (r.ends_on is null or r.next_on <= r.ends_on) and guard < 62 loop
      insert into expenses(trip_id, description, paid_by, amount_cents, currency, rate, amount_trip_cents,
                           split_mode, spent_on, category, note, items, tags, recurring_id)
      values (r.trip_id, r.description, r.paid_by, r.amount_cents, r.currency, r.rate, r.amount_trip_cents,
              coalesce(r.split_mode, 'exact'), r.next_on, r.category, r.note, r.items, coalesce(r.tags, '{}'), r.id)
      returning id into eid;
      insert into expense_shares(expense_id, member_id, cents)
        select eid, k::uuid, v::bigint from jsonb_each_text(r.shares) as t(k, v);
      insert into expense_payers(expense_id, member_id, cents)
        select eid, k::uuid, v::bigint from jsonb_each_text(coalesce(r.payers, '{}'::jsonb)) as t(k, v);
      made := made + 1; guard := guard + 1;
      r.next_on := public.repeat_next(coalesce(r.start_on, r.next_on), r.next_on, r.frequency);
    end loop;
    update recurring_expenses set next_on = r.next_on,
      stopped_at = case when r.ends_on is not null and r.next_on > r.ends_on then now() else null end
    where id = r.id;
  end loop;
  return made;
end $$;

-- ============ 8. changing the home currency: nothing in the old currency may carry over
create or replace function public.update_trip(p_trip uuid, p_name text, p_currency text) returns void
language plpgsql security definer set search_path = public as $$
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
    update trips set budget_cents = null, currency_changed_at = now() where id = p_trip;
  end if;
  update trips set name = trim(p_name), currency = upper(p_currency) where id = p_trip;
end $$;

-- who recorded a payment, so their own phone isn't told about it
alter table public.settlements add column created_by uuid;
alter table public.settlements alter column created_by set default auth.uid();

-- ============ 9. size and number limits (old rows are left alone; NaN and Infinity fail "< 1e9")
alter table public.expenses
  add constraint expenses_bounds check (rate < 1e9 and amount_cents <= 10000000000000 and amount_trip_cents <= 10000000000000) not valid,
  add constraint expenses_sizes check (octet_length(coalesce(items::text, '')) <= 100000
    and coalesce(array_position(receipt_paths, null), 0) = 0 and cardinality(receipt_paths) <= 3
    and octet_length(array_to_string(receipt_paths, ',')) <= 600 and octet_length(coalesce(receipt_path, '')) <= 200) not valid;
alter table public.settlements add constraint settlements_bounds check (cents <= 10000000000000) not valid;
alter table public.trips add constraint trips_sizes check (octet_length(custom_categories::text) <= 4000
  and coalesce(budget_cents, 0) <= 10000000000000) not valid;

create function public.cap_rows() returns trigger language plpgsql security definer set search_path = public as $$
declare n bigint;
begin
  execute format('select count(*) from public.%I where trip_id = $1', tg_table_name) into n using new.trip_id;
  if n >= tg_argv[0]::int then raise exception 'this trip is full'; end if;
  return new;
end $$;
revoke execute on function public.cap_rows() from public, anon, authenticated;
create trigger members_cap before insert on public.members for each row execute function public.cap_rows(100);
create trigger expenses_cap before insert on public.expenses for each row execute function public.cap_rows(5000);
create trigger settlements_cap before insert on public.settlements for each row execute function public.cap_rows(1000);
create trigger comments_cap before insert on public.expense_comments for each row execute function public.cap_rows(2000);

-- ============ 10. receipt photos: the app's own file names only, none added or removed on a locked trip, 60 a day each
create function public.receipt_upload_ok(p_name text) returns boolean
language sql stable security definer set search_path = public as $$
  select p_name ~ '^[0-9a-f-]{36}/[0-9a-f-]{36}\.(jpg|jpeg|png|webp)$'
    and not exists (select 1 from public.trips where id::text = split_part(p_name, '/', 1) and locked_at is not null)
    and (select count(*) from storage.objects where bucket_id = 'receipts' and owner_id = (select auth.uid())::text
         and created_at > now() - interval '1 day') < 60
$$;
revoke execute on function public.receipt_upload_ok(text) from public, anon;
grant execute on function public.receipt_upload_ok(text) to authenticated;
create policy "receipt upload limits" on storage.objects as restrictive for insert to authenticated
  with check (bucket_id <> 'receipts' or public.receipt_upload_ok(name));
create policy "no receipt deletes on a locked trip" on storage.objects as restrictive for delete to authenticated
  using (bucket_id <> 'receipts' or not exists
    (select 1 from public.trips t where t.id::text = (storage.foldername(objects.name))[1] and t.locked_at is not null));

-- ============ 11. tidy-up
-- wrong backup secrets no longer hold a database connection for a second each (the secret can't be guessed)
create or replace function public.export_backup(p_secret text) returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if length(coalesce(p_secret, '')) < 32
     or not exists (select 1 from backup_keys where hash = encode(sha256(convert_to(p_secret, 'utf8')), 'hex')) then
    raise exception 'not allowed';
  end if;
  return jsonb_build_object(
    'exported_at', now(), 'app', 'trip-expenses-server-backup',
    'trips', (select coalesce(jsonb_agg(to_jsonb(t)), '[]') from trips t),
    'members', (select coalesce(jsonb_agg(to_jsonb(m)), '[]') from members m),
    'expenses', (select coalesce(jsonb_agg(to_jsonb(e)
        || jsonb_build_object(
             'expense_shares', (select coalesce(jsonb_agg(jsonb_build_object('member_id', s.member_id, 'cents', s.cents)), '[]') from expense_shares s where s.expense_id = e.id),
             'expense_payers', (select coalesce(jsonb_agg(jsonb_build_object('member_id', p.member_id, 'cents', p.cents)), '[]') from expense_payers p where p.expense_id = e.id))), '[]') from expenses e),
    'settlements', (select coalesce(jsonb_agg(to_jsonb(x)), '[]') from settlements x),
    'comments', (select coalesce(jsonb_agg(to_jsonb(c)), '[]') from expense_comments c),
    'recurring', (select coalesce(jsonb_agg(to_jsonb(r)), '[]') from recurring_expenses r));
end $$;

revoke execute on function public.can_act_on_payment(uuid, uuid, uuid) from authenticated; -- only used inside other functions
revoke execute on function public.join_trip(text, text) from authenticated; -- replaced by join_trip_as
revoke all on public.backup_keys, public.client_errors from anon, authenticated;
do $$
declare f regprocedure;
begin
  for f in select oid::regprocedure from pg_proc where pronamespace = 'public'::regnamespace and prosecdef
      and pg_get_userbyid(proowner) = current_user loop
    execute format('alter function %s set search_path = public, pg_temp', f);
  end loop;
end $$;

commit;
