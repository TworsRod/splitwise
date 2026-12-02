-- Each trip can have a destination currency that new expenses default to (the home currency still drives balances).
alter table public.trips add column local_currency text check (local_currency is null or local_currency ~ '^[A-Z]{3}$');

create function public.set_local_currency(p_trip uuid, p_currency text) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform public.require_email();
  if not is_member(p_trip) then raise exception 'not a member of this trip'; end if;
  update trips set local_currency = nullif(upper(trim(p_currency)), '') where id = p_trip;
end $$;
revoke execute on function public.set_local_currency(uuid, text) from public, anon;
grant execute on function public.set_local_currency(uuid, text) to authenticated;
