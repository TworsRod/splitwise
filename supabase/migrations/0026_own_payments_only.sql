-- 0026: you can only record, edit or undo a payment that is yours (you are the one paying or the one receiving).
-- Exception: a payment between two people who have no account yet (placeholders), because nobody could do it for themselves.
-- This is what restoring a backup relies on, since restored people start as placeholders.
create or replace function public.can_act_on_payment(p_trip uuid, p_from uuid, p_to uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from members where trip_id = p_trip and id in (p_from, p_to) and user_id = auth.uid())
      or not exists (select 1 from members where trip_id = p_trip and id in (p_from, p_to) and not is_placeholder)
$$;
revoke execute on function public.can_act_on_payment(uuid, uuid, uuid) from public, anon;
grant execute on function public.can_act_on_payment(uuid, uuid, uuid) to authenticated;

create or replace function public.record_settlement(p_trip uuid, p_from uuid, p_to uuid, p_cents bigint, p_ref uuid default null) returns uuid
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
  if not can_act_on_payment(p_trip, p_from, p_to) then raise exception 'you can only record your own payments'; end if;
  insert into settlements(trip_id, from_member, to_member, cents, client_ref) values (p_trip, p_from, p_to, p_cents, p_ref)
    returning id into sid;
  return sid;
end $$;

create or replace function public.edit_settlement(p_id uuid, p_cents bigint) returns void
language plpgsql security definer set search_path = public as $$
declare s settlements;
begin
  perform public.require_email();
  if p_cents <= 0 then raise exception 'amount must be above zero'; end if;
  select * into s from settlements where id = p_id and undone_at is null and is_member(trip_id);
  if not found then raise exception 'payment not found'; end if;
  perform public.require_unlocked(s.trip_id);
  if not can_act_on_payment(s.trip_id, s.from_member, s.to_member) then raise exception 'you can only change your own payments'; end if;
  update settlements set cents = p_cents where id = p_id;
end $$;

create or replace function public.undo_settlement(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare s settlements;
begin
  perform public.require_email();
  select * into s from settlements where id = p_id and undone_at is null and is_member(trip_id);
  if not found then return; end if;
  perform public.require_unlocked(s.trip_id);
  if not can_act_on_payment(s.trip_id, s.from_member, s.to_member) then raise exception 'you can only undo your own payments'; end if;
  update settlements set undone_at = now() where id = p_id;
end $$;

revoke execute on function public.record_settlement(uuid, uuid, uuid, bigint, uuid), public.edit_settlement(uuid, bigint), public.undo_settlement(uuid) from public, anon;
grant execute on function public.record_settlement(uuid, uuid, uuid, bigint, uuid), public.edit_settlement(uuid, bigint), public.undo_settlement(uuid) to authenticated;
