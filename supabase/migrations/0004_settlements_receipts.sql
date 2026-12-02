create table public.settlements (
  id uuid primary key default gen_random_uuid(),
  trip_id uuid not null references public.trips(id) on delete cascade,
  from_member uuid not null references public.members(id),
  to_member uuid not null references public.members(id),
  cents bigint not null check (cents > 0),            -- trip-currency minor units
  created_at timestamptz not null default now(),
  undone_at timestamptz,
  check (from_member <> to_member)
);
alter table public.settlements enable row level security;
create policy "members read settlements" on public.settlements
  for select using (public.is_member(trip_id));

create function public.record_settlement(p_trip uuid, p_from uuid, p_to uuid, p_cents bigint)
returns uuid language plpgsql security definer set search_path = public as $$
declare sid uuid;
begin
  if not is_member(p_trip) then raise exception 'not a member of this trip'; end if;
  if (select count(*) from members where trip_id = p_trip and id in (p_from, p_to)) <> 2 then
    raise exception 'both people must be in this trip'; end if;
  insert into settlements(trip_id, from_member, to_member, cents) values (p_trip, p_from, p_to, p_cents)
    returning id into sid;
  return sid;
end $$;

create function public.undo_settlement(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  update settlements set undone_at = now() where id = p_id and undone_at is null and is_member(trip_id);
end $$;

alter table public.expenses add column receipt_path text;

create function public.set_receipt(p_expense uuid, p_path text) returns void
language plpgsql security definer set search_path = public as $$
begin
  -- the file must live in this trip's folder
  update expenses set receipt_path = p_path
  where id = p_expense and is_member(trip_id) and p_path like trip_id::text || '/%';
end $$;

revoke all on function public.record_settlement, public.undo_settlement, public.set_receipt from public, anon;
grant execute on function public.record_settlement, public.undo_settlement, public.set_receipt to authenticated;

-- private bucket; files live under <trip id>/ and only that trip's members can read or add them
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('receipts', 'receipts', false, 5242880, array['image/jpeg','image/png','image/webp']);

create policy "trip members read receipts" on storage.objects for select to authenticated
  using (bucket_id = 'receipts' and public.is_member(((storage.foldername(name))[1])::uuid));
create policy "trip members add receipts" on storage.objects for insert to authenticated
  with check (bucket_id = 'receipts' and public.is_member(((storage.foldername(name))[1])::uuid));
