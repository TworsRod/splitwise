-- Trips, members, and the security rules. Everything is locked by default;
-- you only see a trip if you are a member of it.

create table public.trips (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 1 and 80),
  currency text not null check (currency ~ '^[A-Z]{3}$'),
  invite_code text not null unique default encode(gen_random_bytes(9), 'hex'),
  created_at timestamptz not null default now()
);

create table public.members (
  id uuid primary key default gen_random_uuid(),
  trip_id uuid not null references public.trips(id) on delete cascade,
  user_id uuid not null default auth.uid(),
  name text not null check (char_length(name) between 1 and 40),
  created_at timestamptz not null default now(),
  unique (trip_id, user_id)
);

-- security definer so the policy can check membership without recursing into itself
create function public.is_member(t uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from members where trip_id = t and user_id = auth.uid());
$$;

alter table public.trips enable row level security;
alter table public.members enable row level security;

create policy "members read their trips" on public.trips
  for select using (public.is_member(id));
create policy "members read co-members" on public.members
  for select using (public.is_member(trip_id));
create policy "members rename themselves" on public.members
  for update using (user_id = auth.uid()) with check (user_id = auth.uid());
-- no insert/delete policies: trips and members are only created through the functions below

create function public.create_trip(trip_name text, trip_currency text, my_name text)
returns text language plpgsql security definer set search_path = public as $$
declare t trips;
begin
  if auth.uid() is null then raise exception 'not signed in'; end if;
  insert into trips(name, currency) values (trim(trip_name), upper(trip_currency)) returning * into t;
  insert into members(trip_id, user_id, name) values (t.id, auth.uid(), trim(my_name));
  return t.invite_code;
end $$;

create function public.join_trip(code text, my_name text)
returns uuid language plpgsql security definer set search_path = public as $$
declare t trips;
begin
  if auth.uid() is null then raise exception 'not signed in'; end if;
  select * into t from trips where invite_code = code;
  if not found then raise exception 'invalid invite'; end if;
  insert into members(trip_id, user_id, name) values (t.id, auth.uid(), trim(my_name))
    on conflict (trip_id, user_id) do nothing;
  return t.id;
end $$;

revoke all on function public.create_trip, public.join_trip from public, anon;
grant execute on function public.create_trip, public.join_trip to authenticated;
