create table public.expenses (
  id uuid primary key default gen_random_uuid(),
  trip_id uuid not null references public.trips(id) on delete cascade,
  description text not null check (char_length(description) between 1 and 120),
  paid_by uuid not null references public.members(id),
  amount_cents bigint not null check (amount_cents > 0),         -- as paid, in `currency`
  currency text not null check (currency ~ '^[A-Z]{3}$'),
  rate numeric not null check (rate > 0),                         -- 1 unit of `currency` = rate trip-currency units
  amount_trip_cents bigint not null check (amount_trip_cents > 0),
  split_mode text not null check (split_mode in ('equal','exact','percent','shares')),
  spent_on date not null default current_date,
  created_by uuid not null default auth.uid(),
  created_at timestamptz not null default now(),
  deleted_at timestamptz
);

create table public.expense_shares (
  expense_id uuid not null references public.expenses(id) on delete cascade,
  member_id uuid not null references public.members(id),
  cents bigint not null check (cents >= 0),                       -- trip-currency cents owed by this member
  primary key (expense_id, member_id)
);

alter table public.expenses enable row level security;
alter table public.expense_shares enable row level security;

create policy "members read expenses" on public.expenses
  for select using (public.is_member(trip_id));
create policy "members read shares" on public.expense_shares
  for select using (exists (select 1 from public.expenses e where e.id = expense_id and public.is_member(e.trip_id)));
-- writes only through save_expense / delete_expense below

create function public.save_expense(
  p_id uuid, p_trip uuid, p_description text, p_paid_by uuid, p_amount_cents bigint,
  p_currency text, p_rate numeric, p_amount_trip_cents bigint, p_mode text, p_date date, p_shares jsonb
) returns uuid language plpgsql security definer set search_path = public as $$
declare eid uuid; total bigint;
begin
  if not is_member(p_trip) then raise exception 'not a member of this trip'; end if;
  if not exists (select 1 from members where id = p_paid_by and trip_id = p_trip) then
    raise exception 'payer is not in this trip'; end if;
  select coalesce(sum((value)::bigint), 0) into total from jsonb_each_text(p_shares);
  if total <> p_amount_trip_cents then raise exception 'shares do not add up to the total'; end if;
  if exists (select 1 from jsonb_object_keys(p_shares) k
             where not exists (select 1 from members where id = k::uuid and trip_id = p_trip)) then
    raise exception 'a share belongs to someone outside this trip'; end if;

  -- editing = retire the old row (soft delete) and add the corrected one, so history is kept
  if p_id is not null then
    update expenses set deleted_at = now() where id = p_id and trip_id = p_trip and deleted_at is null;
    if not found then raise exception 'expense not found'; end if;
  end if;
  insert into expenses(trip_id, description, paid_by, amount_cents, currency, rate, amount_trip_cents, split_mode, spent_on)
  values (p_trip, trim(p_description), p_paid_by, p_amount_cents, upper(p_currency), p_rate, p_amount_trip_cents, p_mode, coalesce(p_date, current_date))
  returning id into eid;
  insert into expense_shares(expense_id, member_id, cents)
    select eid, k::uuid, v::bigint from jsonb_each_text(p_shares) as t(k, v);
  return eid;
end $$;

create function public.delete_expense(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  update expenses set deleted_at = now()
  where id = p_id and deleted_at is null and is_member(trip_id);
end $$;

revoke all on function public.save_expense, public.delete_expense from public, anon;
grant execute on function public.save_expense, public.delete_expense to authenticated;
