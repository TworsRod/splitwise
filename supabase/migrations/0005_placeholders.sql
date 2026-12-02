-- People who haven't opened the invite yet. They get a throwaway user_id nobody can sign in as,
-- so every existing rule keeps working; when the real person joins they claim the name.
alter table public.members add column is_placeholder boolean not null default false;

create function public.add_placeholder(p_trip uuid, p_name text) returns uuid
language plpgsql security definer set search_path = public as $$
declare mid uuid;
begin
  if not is_member(p_trip) then raise exception 'not a member of this trip'; end if;
  insert into members(trip_id, user_id, name, is_placeholder)
  values (p_trip, gen_random_uuid(), trim(p_name), true) returning id into mid;
  return mid;
end $$;

-- what someone sees after tapping an invite link: trip name and the names still unclaimed
create function public.trip_preview(code text) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'name', t.name,
    'unclaimed', coalesce((select jsonb_agg(jsonb_build_object('id', m.id, 'name', m.name) order by m.created_at)
                           from members m where m.trip_id = t.id and m.is_placeholder), '[]'::jsonb))
  from trips t where t.invite_code = code;
$$;

create function public.join_trip_as(code text, my_name text, claim uuid default null) returns uuid
language plpgsql security definer set search_path = public as $$
declare t trips;
begin
  if auth.uid() is null then raise exception 'not signed in'; end if;
  select * into t from trips where invite_code = code;
  if not found then raise exception 'invalid invite'; end if;
  if exists (select 1 from members where trip_id = t.id and user_id = auth.uid()) then return t.id; end if;
  if claim is not null then
    update members set user_id = auth.uid(), is_placeholder = false
    where id = claim and trip_id = t.id and is_placeholder;
    if not found then raise exception 'that name was already taken'; end if;
  else
    insert into members(trip_id, user_id, name) values (t.id, auth.uid(), trim(my_name));
  end if;
  return t.id;
end $$;

revoke all on function public.add_placeholder, public.trip_preview, public.join_trip_as from public, anon;
grant execute on function public.add_placeholder, public.trip_preview, public.join_trip_as to authenticated;
