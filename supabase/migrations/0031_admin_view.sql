-- 0031: a view-only admin, who can see every trip. Nobody else's access changes, and the admin
-- gets no way to edit a trip they aren't in: these are read functions, not new table rules.
-- Run once in the SQL editor. Then make yourself the admin (sign in to the app first, and use your own email):
--   insert into public.app_admins select id from auth.users where email = 'you@example.com';
begin;

create table public.app_admins (user_id uuid primary key references auth.users(id) on delete cascade);
alter table public.app_admins enable row level security; -- no policies: only the SQL editor can change who is admin
revoke all on public.app_admins from anon, authenticated;

create function public.is_admin() returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select exists (select 1 from app_admins where user_id = auth.uid())
$$;

-- every trip, newest first. No invite codes (they would let the admin join) and no PayNow numbers.
create function public.admin_trips() returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  if not public.is_admin() then raise exception 'not allowed'; end if;
  return (select coalesce(jsonb_agg(jsonb_build_object(
      'id', t.id, 'name', t.name, 'currency', t.currency, 'created_at', t.created_at, 'archived_at', t.archived_at,
      'people', (select coalesce(jsonb_agg(m.name order by m.created_at), '[]') from members m where m.trip_id = t.id and m.removed_at is null),
      'expenses', (select count(*) from expenses e where e.trip_id = t.id and e.deleted_at is null),
      'total', (select coalesce(sum(e.amount_trip_cents), 0) from expenses e where e.trip_id = t.id and e.deleted_at is null)
    ) order by t.created_at desc), '[]') from trips t);
end $$;

create function public.admin_trip(p_trip uuid) returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  if not public.is_admin() then raise exception 'not allowed'; end if;
  return jsonb_build_object(
    'trip', (select jsonb_build_object('name', name, 'currency', currency) from trips where id = p_trip),
    'members', (select coalesce(jsonb_agg(jsonb_build_object('id', id, 'name', name) order by created_at), '[]') from members where trip_id = p_trip),
    'expenses', (select coalesce(jsonb_agg(jsonb_build_object('id', e.id, 'description', e.description, 'paid_by', e.paid_by,
          'amount_cents', e.amount_cents, 'currency', e.currency, 'amount_trip_cents', e.amount_trip_cents, 'spent_on', e.spent_on,
          'expense_shares', (select coalesce(jsonb_agg(jsonb_build_object('member_id', s.member_id, 'cents', s.cents)), '[]') from expense_shares s where s.expense_id = e.id),
          'expense_payers', (select coalesce(jsonb_agg(jsonb_build_object('member_id', p.member_id, 'cents', p.cents)), '[]') from expense_payers p where p.expense_id = e.id)
        ) order by e.spent_on desc, e.created_at desc), '[]') from expenses e where e.trip_id = p_trip and e.deleted_at is null),
    'settlements', (select coalesce(jsonb_agg(jsonb_build_object('id', id, 'from_member', from_member, 'to_member', to_member, 'cents', cents) order by created_at), '[]')
        from settlements where trip_id = p_trip and undone_at is null));
end $$;

revoke execute on function public.is_admin(), public.admin_trips(), public.admin_trip(uuid) from public, anon;
grant execute on function public.is_admin(), public.admin_trips(), public.admin_trip(uuid) to authenticated;

create or replace function public.schema_version() returns integer language sql immutable as $$ select 31 $$;

commit;
