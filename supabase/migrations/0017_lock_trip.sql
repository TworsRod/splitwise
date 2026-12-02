-- A settled trip can be locked: nothing about it can change until the creator unlocks it.
alter table public.trips add column locked_at timestamptz;

create function public.require_unlocked(t uuid) returns void
language plpgsql stable security definer set search_path = public as $$
begin
  if t is not null and exists (select 1 from trips where id = t and locked_at is not null) then
    raise exception 'This trip is locked. The trip creator can unlock it.';
  end if;
end $$;
revoke execute on function public.require_unlocked(uuid) from public, anon, authenticated;

create function public.set_locked(p_trip uuid, p_locked boolean) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform public.require_email();
  if not is_owner(p_trip) then raise exception 'Only the trip creator can lock or unlock it'; end if;
  if p_locked and exists (
    with e as (select id, paid_by, amount_trip_cents from expenses where trip_id = p_trip and deleted_at is null),
    net as (
      select paid_by m, amount_trip_cents c from e
      union all select s.member_id, -s.cents from expense_shares s join e on e.id = s.expense_id
      union all select from_member, cents from settlements where trip_id = p_trip and undone_at is null
      union all select to_member, -cents from settlements where trip_id = p_trip and undone_at is null)
    select 1 from net group by m having sum(c) <> 0
  ) then raise exception 'Everyone needs to be settled up before you can lock the trip'; end if;
  update trips set locked_at = case when p_locked then now() else null end where id = p_trip;
end $$;
revoke execute on function public.set_locked(uuid, boolean) from public, anon;
grant execute on function public.set_locked(uuid, boolean) to authenticated;

-- put the lock check into every function that changes a trip's money, people or settings
do $$
declare r record; def text; lookup text;
begin
  for r in
    select * from (values
      ('add_placeholder','p_trip'), ('catch_up_recurring','p_trip'), ('record_settlement','p_trip'), ('regenerate_invite','p_trip'),
      ('update_trip','p_trip'), ('set_archived','p_trip'), ('set_budget','p_trip'), ('set_local_currency','p_trip'), ('save_expense_v3','p_trip'),
      ('delete_expense','(select trip_id from expenses where id = p_id)'), ('restore_expense','(select trip_id from expenses where id = p_id)'),
      ('edit_settlement','(select trip_id from settlements where id = p_id)'), ('undo_settlement','(select trip_id from settlements where id = p_id)'),
      ('make_recurring','(select trip_id from expenses where id = p_expense)'), ('set_receipt','(select trip_id from expenses where id = p_expense)'),
      ('stop_recurring','(select trip_id from recurring_expenses where id = p_id)'),
      ('remove_member','(select trip_id from members where id = p_member)'), ('rename_member','(select trip_id from members where id = p_member)'),
      ('join_trip','(select id from trips where invite_code = code)'), ('join_trip_as','(select id from trips where invite_code = code)')
    ) v(fn, expr)
  loop
    for def in select pg_get_functiondef(p.oid) from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname = r.fn
    loop
      execute replace(def, 'perform public.require_email();', 'perform public.require_email();' || E'\n  perform public.require_unlocked(' || r.expr || ');');
    end loop;
  end loop;
end $$;
