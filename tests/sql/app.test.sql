-- Real-database checks for the money and permission rules. Runs as the app's own roles, the way the phone does.
\set ON_ERROR_STOP on
\set alice '''a1111111-1111-1111-1111-111111111111'''
\set bob   '''b2222222-2222-2222-2222-222222222222'''
\set carol '''c3333333-3333-3333-3333-333333333333'''
\set guest '''d4444444-4444-4444-4444-444444444444'''

create schema t;
grant usage on schema t to authenticated, anon;
create function t.as_user(u uuid, anon boolean default false) returns void language plpgsql as $$
begin perform set_config('request.jwt.claims', json_build_object('sub', u, 'is_anonymous', anon)::text, false); perform set_config('role', case when anon then 'authenticated' else 'authenticated' end, false); end $$;
create function t.throws(q text, frag text) returns void language plpgsql as $$
begin
  begin execute q; exception when others then
    if sqlerrm like '%' || frag || '%' then return; end if;
    raise exception 'expected an error containing "%", got "%"  [%]', frag, sqlerrm, q;
  end;
  raise exception 'expected an error containing "%" but it worked  [%]', frag, q;
end $$;
create function t.eq(actual anyelement, expected anyelement, label text) returns void language plpgsql as $$
begin if actual is distinct from expected then raise exception 'FAIL %: expected %, got %', label, expected, actual; end if; raise notice 'ok  %', label; end $$;
create function t.bal(trip uuid) returns bigint language sql as $$ select cents from my_trip_balances() where trip_id = trip $$;

-- ===================== sign-in rules
reset role; select t.as_user(:guest::uuid, true);
select t.throws($$select create_trip('Nope','JPY','Guest')$$, 'Sign in with your email');

-- ===================== a trip with three people
reset role; select t.as_user(:alice::uuid);
select create_trip('Japan', 'jpy', 'Alice') as code \gset
select id as trip from trips where invite_code = :'code' \gset
select id as ma from members where trip_id = :'trip' \gset
select t.eq((select currency from trips where id = :'trip'), 'JPY', 'trip currency is upper-cased');
select add_placeholder(:'trip', 'Cara') as mc \gset

reset role; select t.as_user(:bob::uuid);
select t.eq((select count(*)::int from trips where id = :'trip'), 0, 'a stranger cannot see the trip');
select join_trip(:'code', 'Bob');
select id as mb from members where trip_id = :'trip' and user_id = :bob::uuid \gset

-- ===================== saving expenses
reset role; select t.as_user(:alice::uuid);
select save_expense_v4(null, :'trip', 'Ramen', :'ma', 3000, 'JPY', 1, 3000, 'equal', current_date,
  jsonb_build_object(:'ma', 1000, :'mb', 1000, :'mc', 1000), 'food', null, null, gen_random_uuid()) as e1 \gset
select t.eq(t.bal(:'trip'), 2000::bigint, 'payer is owed the other two shares');
reset role; select t.as_user(:bob::uuid);
select t.eq(t.bal(:'trip'), -1000::bigint, 'a sharer owes their share');

reset role; select t.as_user(:alice::uuid);
select t.throws(format($$select save_expense_v4(null, %L, 'Bad', %L, 3000, 'JPY', 1, 3000, 'equal', current_date, %L::jsonb, 'food', null, null, gen_random_uuid())$$,
  :'trip', :'ma', jsonb_build_object(:'ma', 1000, :'mb', 1000)::text), 'shares do not add up');
select t.throws(format($$select save_expense_v4(null, %L, 'Bad', %L, 3000, 'JPY', 2, 3000, 'equal', current_date, %L::jsonb, 'food', null, null, gen_random_uuid())$$,
  :'trip', :'ma', jsonb_build_object(:'ma', 3000)::text), 'do not match');
select t.throws(format($$select save_expense_v4(null, %L, 'Bad', %L, 0, 'JPY', 1, 0, 'equal', current_date, '{}'::jsonb, 'food', null, null, gen_random_uuid())$$,
  :'trip', :'ma'), 'more than zero');

-- two people paid
select save_expense_v4(null, :'trip', 'Taxi', :'ma', 3000, 'JPY', 1, 3000, 'equal', current_date,
  jsonb_build_object(:'ma', 1000, :'mb', 1000, :'mc', 1000), 'transport', null, null, gen_random_uuid(), '{day1,fun}',
  jsonb_build_object(:'ma', 1500, :'mb', 1500)) as e2 \gset
select t.eq(t.bal(:'trip'), 2500::bigint, 'two payers: Alice');
select t.throws(format($$select save_expense_v4(null, %L, 'Bad', %L, 3000, 'JPY', 1, 3000, 'equal', current_date, %L::jsonb, 'food', null, null, gen_random_uuid(), '{}', %L::jsonb)$$,
  :'trip', :'ma', jsonb_build_object(:'ma', 1000, :'mb', 1000, :'mc', 1000)::text, jsonb_build_object(:'ma', 1000, :'mb', 1000)::text), 'does not add up');
select t.eq((select tags from expenses where id = :'e2'), '{day1,fun}'::text[], 'tags are saved');

-- the same phone sending twice makes one expense
select gen_random_uuid() as ref \gset
select save_expense_v4(null, :'trip', 'Coffee', :'ma', 600, 'JPY', 1, 600, 'equal', current_date, jsonb_build_object(:'ma', 300, :'mb', 300), 'drinks', null, null, :'ref') as c1 \gset
select save_expense_v4(null, :'trip', 'Coffee', :'ma', 600, 'JPY', 1, 600, 'equal', current_date, jsonb_build_object(:'ma', 300, :'mb', 300), 'drinks', null, null, :'ref') as c2 \gset
select t.eq(:'c1'::uuid, :'c2'::uuid, 'same ref returns the same expense');
select t.eq((select count(*)::int from expenses where description = 'Coffee'), 1, 'and only one row exists');

-- editing keeps history
select save_expense_v4(:'c1', :'trip', 'Coffee beans', :'ma', 600, 'JPY', 1, 600, 'equal', current_date, jsonb_build_object(:'ma', 300, :'mb', 300), 'drinks', null, null, gen_random_uuid()) as c3 \gset
select t.eq((select deleted_at is not null from expenses where id = :'c1'), true, 'edit soft-deletes the old version');
select t.eq((select coalesce(root_id, id) = :'c1'::uuid from expenses where id = :'c3'), true, 'new version points at the first one');

-- ===================== payments
reset role; select t.as_user(:bob::uuid);
select t.eq(t.bal(:'trip'), -800::bigint, 'Bob balance before paying');
select gen_random_uuid() as sref \gset
select record_settlement(:'trip', :'mb', :'ma', 500, :'sref') as s1 \gset
select record_settlement(:'trip', :'mb', :'ma', 500, :'sref') as s2 \gset
select t.eq(:'s1'::uuid, :'s2'::uuid, 'a payment sent twice is recorded once');
select t.eq((select count(*)::int from settlements where trip_id = :'trip'), 1, 'one payment row');
select t.eq(t.bal(:'trip'), -300::bigint, 'Bob owes 500 less after paying');
select t.throws(format($$select record_settlement(%L, %L, %L, 100)$$, :'trip', :'mb', :'mb'), 'two different people');
select t.throws(format($$select record_settlement(%L, %L, %L, 100)$$, :'trip', :'ma', :'mc'), 'your own payments');
select t.throws(format($$select record_settlement(%L, %L, %L, 100)$$, :'trip', :'mc', :'ma'), 'your own payments');
select record_settlement(:'trip', :'mc', :'mb', 100) as s3 \gset
select t.eq((select count(*)::int from settlements where id = :'s3'), 1, 'you can record a payment you are part of (placeholder paying you)');
reset role; select t.as_user(:alice::uuid);
select t.throws(format($$select undo_settlement(%L)$$, :'s3'), 'your own payments');
select t.throws(format($$select edit_settlement(%L, 50)$$, :'s3'), 'your own payments');
select edit_settlement(:'s1', 400);
select t.eq((select cents::int from settlements where id = :'s1'), 400, 'the receiver can change the payment');
select edit_settlement(:'s1', 500);
reset role; select t.as_user(:bob::uuid);
select undo_settlement(:'s3');
select t.eq((select undone_at is not null from settlements where id = :'s3'), true, 'a party can undo');

select t.throws(format($$select record_settlement(%L, %L, %L, 0)$$, :'trip', :'mb', :'ma'), 'more than zero');

-- ===================== strangers
reset role; select t.as_user(:carol::uuid);
select t.eq((select count(*)::int from expenses), 0, 'a stranger sees no expenses');
select t.throws(format($$select record_settlement(%L, %L, %L, 100)$$, :'trip', :'mb', :'ma'), 'not a member');
select t.throws(format($$insert into expenses(trip_id, description) values (%L, 'x')$$, :'trip'), 'permission denied');

-- ===================== custom categories
reset role; select t.as_user(:alice::uuid);
select set_custom_categories(:'trip', '[{"k":"c_gifts","l":"🎁 Gifts"}]');
select t.eq((select custom_categories -> 0 ->> 'l' from trips where id = :'trip'), '🎁 Gifts', 'custom category saved');
select t.throws(format($$select set_custom_categories(%L, '[{"k":"Bad Key","l":"x"}]')$$, :'trip'), 'each category needs');
select save_expense_v4(null, :'trip', 'Omiyage', :'ma', 1000, 'JPY', 1, 1000, 'equal', current_date, jsonb_build_object(:'ma', 1000), 'c_gifts', null, null, gen_random_uuid());
select t.throws(format($$select save_expense_v4(null, %L, 'X', %L, 1000, 'JPY', 1, 1000, 'equal', current_date, %L::jsonb, 'Bad Cat!', null, null, gen_random_uuid())$$,
  :'trip', :'ma', jsonb_build_object(:'ma', 1000)::text), 'expenses_category_check');

-- ===================== locking needs everyone settled
select t.throws(format($$select set_locked(%L, true)$$, :'trip'), 'settled up');

-- ===================== error log is for signed-in people
reset role; set role anon;
select t.throws($$select report_error('boom', null, null, null)$$, 'permission denied');
reset role; select t.as_user(:alice::uuid);
select report_error('boom', 'detail', '/x', 'agent');

-- ===================== server backup
reset role; set role anon;
select t.throws($$select export_backup('not-the-secret-not-the-secret-not-the-secret')$$, 'not allowed');
reset role;
insert into backup_keys(hash) values (encode(sha256(convert_to('a-long-random-secret-for-the-test-1234567890', 'utf8')), 'hex'));
set role anon;
select export_backup('a-long-random-secret-for-the-test-1234567890') as bk \gset
reset role;
select t.eq((:'bk'::jsonb -> 'trips' -> 0 ->> 'name'), 'Japan', 'backup has the trip');
select t.eq(jsonb_array_length(:'bk'::jsonb -> 'expenses') >= 3, true, 'backup has the expenses');
select t.eq(jsonb_array_length((:'bk'::jsonb -> 'expenses') -> 0 -> 'expense_shares') >= 1, true, 'backup has the shares inside each expense');

-- ===================== clearing out old trash
update expenses set deleted_at = now() - interval '100 days' where id = :'c1';        -- old version of a live expense: stays
insert into expenses(trip_id, description, paid_by, amount_cents, currency, rate, amount_trip_cents, split_mode, spent_on, category, deleted_at, created_by)
  select :'trip', 'Gone', :'ma', 100, 'JPY', 1, 100, 'equal', current_date, 'food', now() - interval '100 days', :alice::uuid;
select t.eq((select count(*)::int from expenses where description = 'Gone'), 1, 'old deleted expense exists before the purge');
select purge_old_trash();
select t.eq((select count(*)::int from expenses where description = 'Gone'), 0, 'old deleted expense is purged');
select t.eq((select count(*)::int from expenses where id = :'c1'), 1, 'edit history of a live expense is kept');
select t.eq((select count(*)::int from expenses where id = :'e1' and deleted_at is null), 1, 'live expenses are untouched');
insert into client_errors(user_id, message, created_at) values (:alice::uuid, 'old', now() - interval '90 days');
select purge_old_trash();
select t.eq((select count(*)::int from client_errors where message = 'old'), 0, 'old error log rows are purged');
select t.throws($$set role authenticated; select purge_old_trash()$$, 'permission denied');
reset role;

-- ===================== notification settings and the storage meter
reset role;
insert into push_subs(endpoint, user_id, p256dh, auth) values ('ep-a', :alice::uuid, 'k', 'a'), ('ep-b', :bob::uuid, 'k', 'a');
select t.as_user(:alice::uuid);
select t.eq((select expenses from my_push_prefs('ep-a')), true, 'pings are on by default');
select set_push_prefs('ep-a', false, true);
select t.eq((select expenses from my_push_prefs('ep-a')), false, 'expense pings can be switched off');
select t.eq((select payments from my_push_prefs('ep-a')), true, 'payment pings stay on');
select set_push_prefs('ep-b', false, false);
select t.eq((select count(*)::int from my_push_prefs('ep-b')), 0, 'you cannot read someone else''s settings');
reset role;
select t.eq((select want_expenses from push_subs where endpoint = 'ep-b'), true, 'you cannot change someone else''s settings');
insert into storage.objects(bucket_id, name, metadata) values ('receipts', 'x/1.jpg', '{"size": 1000}'), ('receipts', 'x/2.jpg', '{"size": 2500}'), ('other', 'y.jpg', '{"size": 99999}');
select t.as_user(:alice::uuid);
select t.eq(receipt_storage_bytes(), 3500::bigint, 'storage meter adds up receipt photos only');
reset role; select t.as_user(:guest::uuid, true);
select t.throws($$select receipt_storage_bytes()$$, 'Sign in with your email');
reset role;
