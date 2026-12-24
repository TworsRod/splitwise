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
select join_trip_as(:'code', 'Bob');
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
insert into push_subs(endpoint, user_id, p256dh, auth) values ('https://web.push.apple.com/ep-a', :alice::uuid, 'k', 'a'), ('https://web.push.apple.com/ep-b', :bob::uuid, 'k', 'a');
select t.as_user(:alice::uuid);
select t.eq((select expenses from my_push_prefs('https://web.push.apple.com/ep-a')), true, 'pings are on by default');
select set_push_prefs('https://web.push.apple.com/ep-a', false, true);
select t.eq((select expenses from my_push_prefs('https://web.push.apple.com/ep-a')), false, 'expense pings can be switched off');
select t.eq((select payments from my_push_prefs('https://web.push.apple.com/ep-a')), true, 'payment pings stay on');
select set_push_prefs('https://web.push.apple.com/ep-b', false, false);
select t.eq((select count(*)::int from my_push_prefs('https://web.push.apple.com/ep-b')), 0, 'you cannot read someone else''s settings');
reset role;
select t.eq((select want_expenses from push_subs where endpoint = 'https://web.push.apple.com/ep-b'), true, 'you cannot change someone else''s settings');
insert into storage.objects(bucket_id, name, metadata) values ('receipts', 'x/1.jpg', '{"size": 1000}'), ('receipts', 'x/2.jpg', '{"size": 2500}'), ('other', 'y.jpg', '{"size": 99999}');
select t.as_user(:alice::uuid);
select t.eq(receipt_storage_bytes(), 3500::bigint, 'storage meter adds up receipt photos only');
reset role; select t.as_user(:guest::uuid, true);
select t.throws($$select receipt_storage_bytes()$$, 'Sign in with your email');
reset role;

-- ===================== 0029: notifications need an email sign-in and a real push service
\set dave  '''e5555555-5555-5555-5555-555555555555'''
\set erin  '''f6666666-6666-6666-6666-666666666666'''
\set frank '''a7777777-7777-7777-7777-777777777777'''
reset role; select t.as_user(:guest::uuid, true);
select t.throws($$select save_push_sub('https://fcm.googleapis.com/x', 'k', 'a')$$, 'Sign in with your email');
reset role; select t.as_user(:dave::uuid);
select t.throws($$select save_push_sub('https://evil.example/x', 'k', 'a')$$, 'push_subs_sane');
select t.throws($$select save_push_sub('https://fcm.googleapis.com.evil.example/x', 'k', 'a')$$, 'push_subs_sane');
select save_push_sub('https://jmt17.google.com/fcm/send/1', 'k', 'a'); -- Chrome on Android
select save_push_sub('https://web.push.apple.com/p' || g, 'k', 'a') from generate_series(1, 12) g;
reset role;
select t.eq((select count(*)::int from push_subs where user_id = :dave::uuid), 10, 'only the newest 10 phones are kept');

-- ===================== several payers, locking, and the link of a locked trip
select t.as_user(:dave::uuid);
select create_trip('Bali', 'SGD', 'Dave') as code2 \gset
select id as bali from trips where invite_code = :'code2' \gset
select id as md from members where trip_id = :'bali' \gset
reset role; select t.as_user(:erin::uuid);
select join_trip_as(:'code2', 'Erin');
select id as me from members where trip_id = :'bali' and user_id = :erin::uuid \gset
reset role; select t.as_user(:bob::uuid);
select join_trip_as(:'code2', 'Bob');
select id as mbb from members where trip_id = :'bali' and user_id = :bob::uuid \gset
reset role; select t.as_user(:dave::uuid);
select save_expense_v4(null, :'bali', 'Villa', :'md', 900, 'SGD', 1, 900, 'equal', current_date,
  jsonb_build_object(:'md', 300, :'me', 300, :'mbb', 300), 'other', null, null, gen_random_uuid(), '{}',
  jsonb_build_object(:'md', 450, :'me', 450)) as v1 \gset
reset role; select t.as_user(:bob::uuid);
select record_settlement(:'bali', :'mbb', :'md', 150);
select record_settlement(:'bali', :'mbb', :'me', 150);
reset role; select t.as_user(:dave::uuid);
select set_locked(:'bali', true);
select t.eq((select locked_at is not null from trips where id = :'bali'), true, 'a settled trip with two payers can be locked');
reset role; select t.as_user(:erin::uuid);
select t.eq(join_trip_as(:'code2', 'Erin'), :'bali'::uuid, 'a member can open the link of a locked trip');
select t.throws(format($$select add_comment(%L, %L, 'hi')$$, :'bali', :'v1'), 'locked');
reset role; select t.as_user(:carol::uuid);
select t.throws(format($$select join_trip_as(%L, 'Carol')$$, :'code2'), 'locked');
reset role; select t.as_user(:dave::uuid);
select set_locked(:'bali', false);

-- ===================== removing someone
select remove_member(:'mbb');
select t.eq((select invite_code <> :'code2' from trips where id = :'bali'), true, 'removing someone changes the invite link');
reset role; select t.as_user(:bob::uuid);
select t.throws(format($$select join_trip_as(%L, 'Bob')$$, :'code2'), 'invalid invite');
reset role; select t.as_user(:dave::uuid);
select t.throws(format($$select save_expense_v4(null, %L, 'Late', %L, 100, 'SGD', 1, 100, 'equal', current_date, %L::jsonb, 'food', null, null, gen_random_uuid())$$,
  :'bali', :'md', jsonb_build_object(:'md', 50, :'mbb', 50)::text), 'has left this trip');
select save_expense_v4(:'v1', :'bali', 'Villa 2 nights', :'md', 900, 'SGD', 1, 900, 'equal', current_date,
  jsonb_build_object(:'md', 300, :'me', 300, :'mbb', 300), 'other', null, null, gen_random_uuid(), '{}',
  jsonb_build_object(:'md', 450, :'me', 450)) as v2 \gset
select t.eq((select count(*)::int from expense_shares where expense_id = :'v2'), 3, 'an edit keeps someone who has left');
select t.throws(format($$select delete_expense(%L)$$, :'v1'), 'someone else changed');
select t.throws(format($$select rename_member(%L, 'Bobby')$$, :'mbb'), 'could not rename');

-- ===================== the owner leaves: the next member takes over, not someone who joins later
select remove_member(:'md');
reset role; select t.as_user(:erin::uuid);
select t.eq(is_owner(:'bali'), true, 'ownership passes to the next member');
select invite_code as code3 from trips where id = :'bali' \gset
reset role; select t.as_user(:carol::uuid);
select join_trip_as(:'code3', 'Carol');
select id as mcc from members where trip_id = :'bali' and user_id = :carol::uuid \gset
select t.eq(is_owner(:'bali'), false, 'someone who joins later is not the owner');

-- ===================== "delete my data" also covers a trip already left
reset role; select t.as_user(:frank::uuid);
select join_trip_as(:'code3', 'Frank');
select id as mf from members where trip_id = :'bali' and user_id = :frank::uuid \gset
select remove_member(:'mf');
select forget_me();
reset role;
select t.eq((select name from members where id = :'mf'), 'Former member', 'the name is removed there too');

-- ===================== repeating expenses
select t.eq(repeat_next('2026-01-31', '2026-01-31', 'monthly'), date '2026-02-28', 'monthly from 31 Jan is 28 Feb');
select t.eq(repeat_next('2026-01-31', '2026-02-28', 'monthly'), date '2026-03-31', 'then the 31st again');
select t.as_user(:erin::uuid);
select t.throws(format($$select make_recurring(%L, 'weekly', null)$$, :'v2'), 'has left the trip');
select save_expense_v4(null, :'bali', 'Scooter', :'me', 1000, 'SGD', 1, 1000, 'percent', (now() at time zone 'Asia/Singapore')::date - 1,
  jsonb_build_object(:'me', 500, :'mcc', 500), 'transport', null, null, gen_random_uuid(), '{daily}',
  jsonb_build_object(:'me', 600, :'mcc', 400)) as r1 \gset
select make_recurring(:'r1', 'daily', null) as series1 \gset
select t.throws(format($$select make_recurring(%L, 'daily', null)$$, :'r1'), 'already repeats');
select t.eq(catch_up_recurring(:'bali'), 1, 'one repeat is due');
select id as copy from expenses where recurring_id = :'series1' and id <> :'r1' \gset
select t.eq((select split_mode from expenses where id = :'copy'), 'percent', 'the repeat keeps the split type');
select t.eq((select tags from expenses where id = :'copy'), '{daily}'::text[], 'and the tags');
select t.eq((select count(*)::int from expense_payers where expense_id = :'copy'), 2, 'and both payers');
select delete_expense(:'r1');
select t.eq((select stopped_at is not null from recurring_expenses where id = :'series1'), true, 'deleting the repeated expense stops the repeat');
select restore_expense(:'r1');
select t.eq((select stopped_at is null from recurring_expenses where id = :'series1'), true, 'undoing the delete starts it again');
reset role;
update recurring_expenses set next_on = (now() at time zone 'Asia/Singapore')::date - 5 where id = :'series1';
select t.as_user(:erin::uuid);
select set_archived(:'bali', true);
select t.eq(catch_up_recurring(:'bali'), 0, 'an archived trip does not repeat');
select set_archived(:'bali', false);
select t.eq(catch_up_recurring(:'bali'), 1, 'restoring it skips the days missed');
select t.throws(format($$select remove_member(%L)$$, :'mcc'), 'unsettled balance');

-- ===================== changing the home currency
select create_trip('Oops', 'SGD', 'Erin') as code4 \gset
select id as oops from trips where invite_code = :'code4' \gset
select id as mo from members where trip_id = :'oops' \gset
select save_expense_v4(null, :'oops', 'Wrong', :'mo', 100000, 'SGD', 1, 100000, 'equal', current_date, jsonb_build_object(:'mo', 100000), 'food', null, null, gen_random_uuid()) as w1 \gset
select set_budget(:'oops', 500000);
select make_recurring(:'w1', 'monthly', null) as series2 \gset
select delete_expense(:'w1');
select update_trip(:'oops', 'Oops', 'JPY');
select t.eq((select budget_cents is null from trips where id = :'oops'), true, 'changing currency clears the budget');
select t.eq((select stopped_at is not null from recurring_expenses where id = :'series2'), true, 'and stops repeats');
select t.throws(format($$select restore_expense(%L)$$, :'w1'), 'changed currency');
select t.throws(format($$select save_expense_v4(null, %L, 'x', %L, 100, 'JPY', 'NaN', 100, 'equal', current_date, %L::jsonb, 'food', null, null, gen_random_uuid())$$,
  :'oops', :'mo', jsonb_build_object(:'mo', 100)::text), 'expenses_bounds');

-- ===================== receipt photos
select save_expense_v4(null, :'oops', 'Photo', :'mo', 100, 'JPY', 1, 100, 'equal', current_date, jsonb_build_object(:'mo', 100), 'food', null, null, gen_random_uuid()) as p1 \gset
select set_receipts(:'p1', array[:'oops' || '/11111111-1111-1111-1111-111111111111.jpg']);
select save_expense_v4(:'p1', :'oops', 'Photo 2', :'mo', 100, 'JPY', 1, 100, 'equal', current_date, jsonb_build_object(:'mo', 100), 'food', null, null, gen_random_uuid()) as p2 \gset
select t.eq((select cardinality(receipt_paths) from expenses where id = :'p2'), 1, 'an edit keeps the receipt photo');
insert into storage.objects(bucket_id, name, owner_id) values ('receipts', :'oops' || '/22222222-2222-2222-2222-222222222222.jpg', :erin);
select t.throws(format($$insert into storage.objects(bucket_id, name, owner_id) values ('receipts', %L, 'x')$$, :'oops' || '/sub/x.jpg'), 'row-level security');
select set_locked(:'oops', true);
select t.throws(format($$insert into storage.objects(bucket_id, name, owner_id) values ('receipts', %L, 'x')$$, :'oops' || '/33333333-3333-3333-3333-333333333333.jpg'), 'row-level security');
reset role;

-- ===================== 0030: database version
reset role; select t.as_user(:alice::uuid);
select t.eq(schema_version(), 31, 'the database says which version it is');

-- ===================== 0030: one rate for the trip
select create_trip('Korea', 'SGD', 'Alice') as code5 \gset
select id as korea from trips where invite_code = :'code5' \gset
select id as ka from members where trip_id = :'korea' \gset
reset role; select t.as_user(:bob::uuid);
select join_trip_as(:'code5', 'Bob');
select id as kb from members where trip_id = :'korea' and user_id = :bob::uuid \gset
select t.throws(format($$select set_local_rate(%L, 0.001)$$, :'korea'), 'destination currency');
select set_local_currency(:'korea', 'krw');
select set_local_rate(:'korea', 0.00095);
select t.eq((select local_rate from trips where id = :'korea'), 0.00095, 'the trip rate is saved');
select t.throws(format($$select set_local_rate(%L, 'NaN')$$, :'korea'), 'look right');
select set_local_currency(:'korea', 'KRW');
select t.eq((select local_rate is not null from trips where id = :'korea'), true, 'saving the same currency keeps the rate');
select set_local_currency(:'korea', 'JPY');
select t.eq((select local_rate is null from trips where id = :'korea'), true, 'a new destination currency drops the old rate');
reset role; select t.as_user(:carol::uuid);
select t.throws(format($$select set_local_rate(%L, 1)$$, :'korea'), 'not a member');

-- ===================== 0030: who removed an expense
reset role; select t.as_user(:alice::uuid);
select save_expense_v4(null, :'korea', 'BBQ', :'ka', 5000, 'SGD', 1, 5000, 'equal', current_date, jsonb_build_object(:'ka', 2500, :'kb', 2500), 'food', null, null, gen_random_uuid()) as k1 \gset
reset role; select t.as_user(:bob::uuid);
select delete_expense(:'k1');
select t.eq((select deleted_by from expenses where id = :'k1'), :bob::uuid, 'remembers who removed it');
select restore_expense(:'k1');
select t.eq((select deleted_by is null from expenses where id = :'k1'), true, 'and forgets on restore');

-- ===================== 0030: changing a repeating expense
reset role; select t.as_user(:alice::uuid);
select make_recurring(:'k1', 'monthly', null) as ks \gset
select save_expense_v4(:'k1', :'korea', 'BBQ and soju', :'kb', 6000, 'SGD', 1, 6000, 'equal', current_date, jsonb_build_object(:'ka', 3000, :'kb', 3000), 'food', null, null, gen_random_uuid()) as k2 \gset
select update_recurring(:'ks', :'k2');
select t.eq((select description || ' ' || amount_cents || ' ' || (shares ->> :'ka') from recurring_expenses where id = :'ks'), 'BBQ and soju 6000 3000', 'future repeats use the edited expense');
select t.eq((select next_on from recurring_expenses where id = :'ks'), (current_date + interval '1 month')::date, 'and keep their dates');
select update_recurring(:'ks', :'k2', 'weekly');
select t.eq((select frequency || ' ' || next_on from recurring_expenses where id = :'ks'), 'weekly ' || (current_date + 7), 'a new frequency counts from that expense');
select t.throws(format($$select update_recurring(%L, %L, 'hourly')$$, :'ks', :'k2'), 'unknown repeat');
select t.throws(format($$select update_recurring(%L, %L)$$, :'ks', :'e1'), 'expense not found'); -- another trip's expense
reset role; select t.as_user(:carol::uuid);
select t.throws(format($$select update_recurring(%L, %L)$$, :'ks', :'k2'), 'not in your trip');
reset role; select t.as_user(:alice::uuid);
select stop_recurring(:'ks');
select t.throws(format($$select update_recurring(%L, %L)$$, :'ks', :'k2'), 'stopped');

-- ===================== 0030: balances from the database match the home page's
select t.eq((select trip_balances(:'korea') ->> :'ka')::bigint, t.bal(:'korea'), 'database balance matches for Alice');
reset role; select t.as_user(:bob::uuid);
select t.eq((select trip_balances(:'korea') ->> :'kb')::bigint, t.bal(:'korea'), 'and for Bob');
select t.eq((select sum(value::bigint)::bigint from jsonb_each_text(trip_balances(:'korea'))), 0::bigint, 'and adds up to zero');
reset role; select t.as_user(:carol::uuid);
select t.eq(trip_balances(:'korea'), '{}'::jsonb, 'a stranger gets nothing');

-- ===================== 0030: only the database can ask for a push
reset role;
create table t.sent (headers jsonb);
grant insert, select on t.sent to authenticated;
create or replace function net.http_post(url text, body jsonb default '{}', headers jsonb default '{}') returns bigint
language sql as $$ insert into t.sent(headers) values (headers); select 1::bigint $$;
select t.as_user(:alice::uuid);
select t.throws($$select * from notify_secret$$, 'permission denied');
select save_expense_v4(null, :'korea', 'Cab', :'ka', 1000, 'SGD', 1, 1000, 'equal', current_date, jsonb_build_object(:'ka', 500, :'kb', 500), 'transport', null, null, gen_random_uuid()) as k3 \gset
reset role;
select t.eq((select headers ->> 'x-notify-secret' from t.sent order by ctid desc limit 1), (select secret from notify_secret), 'the push request carries the secret');
select t.eq((select length(secret) from notify_secret), 48, 'and the secret is long');

-- ===================== 0030: 100 MB of photos a trip
insert into storage.objects(bucket_id, name, metadata) values ('receipts', :'korea' || '/44444444-4444-4444-4444-444444444444.jpg', '{"size": 104857600}');
select t.as_user(:alice::uuid);
select t.throws(format($$insert into storage.objects(bucket_id, name, owner_id) values ('receipts', %L, 'x')$$, :'korea' || '/55555555-5555-5555-5555-555555555555.jpg'), 'row-level security');

-- ===================== 0030: the backup
reset role; set role anon;
select export_backup('a-long-random-secret-for-the-test-1234567890') as bk2 \gset
select t.throws($$select backup_photos('a-long-random-secret-for-the-test-1234567890')$$, 'permission denied');
reset role;
select t.eq((select count(*)::int from jsonb_array_elements(:'bk2'::jsonb -> 'trips') x where x ? 'invite_code'), 0, 'no invite codes in the backup');
select t.eq(jsonb_array_length(:'bk2'::jsonb -> 'errors') >= 1, true, 'the backup carries recent app errors');
set role service_role;
select backup_photos('a-long-random-secret-for-the-test-1234567890') as photos \gset
reset role;
select t.eq(:'photos'::jsonb ? (:'korea' || '/44444444-4444-4444-4444-444444444444.jpg'), true, 'the photo list for the backup');
select t.throws($$select backup_photos('not-the-secret-not-the-secret-not-the-secret')$$, 'not allowed');

-- ===================== 0031: the admin sees every trip, and only the admin
reset role; select t.as_user(:carol::uuid);
select t.eq(is_admin(), false, 'nobody is admin by default');
select t.throws($$select admin_trips()$$, 'not allowed');
select t.throws(format($$select admin_trip(%L)$$, :'korea'), 'not allowed');
select t.throws(format($$insert into app_admins values (%L)$$, :carol), 'permission denied');
reset role;
insert into auth.users(id) values (:carol::uuid) on conflict do nothing;
insert into app_admins values (:carol::uuid);
select t.as_user(:carol::uuid);
select t.eq(is_admin(), true, 'the admin');
select t.eq((select count(*)::int from jsonb_array_elements(admin_trips()) x where x ->> 'id' = :'korea'), 1, 'sees a trip they are not in');
select t.eq(jsonb_array_length(admin_trip(:'korea') -> 'expenses') > 0, true, 'and its expenses');
select t.eq((select count(*)::int from trips where id = :'korea'), 0, 'but the tables stay closed');
select t.throws(format($$select update_trip(%L, 'x', 'SGD')$$, :'korea'), '');
reset role; set role anon;
select t.throws($$select admin_trips()$$, 'permission denied');
reset role;
