-- Offline support: each new expense carries a client-made reference, so a retry after a dropped
-- connection can never create the same expense twice.
alter table public.expenses add column client_ref uuid;
create unique index expenses_client_ref_idx on public.expenses (trip_id, client_ref) where client_ref is not null;

create function public.save_expense_v3(
  p_id uuid, p_trip uuid, p_description text, p_paid_by uuid, p_amount_cents bigint,
  p_currency text, p_rate numeric, p_amount_trip_cents bigint, p_mode text, p_date date, p_shares jsonb,
  p_category text, p_note text, p_items jsonb, p_ref uuid
) returns uuid language plpgsql security definer set search_path = public as $$
declare eid uuid; total bigint; root uuid; rec uuid;
begin
  if not is_member(p_trip) then raise exception 'not a member of this trip'; end if;
  if p_ref is not null then
    select id into eid from expenses where trip_id = p_trip and client_ref = p_ref;
    if found then return eid; end if;
  end if;
  if not exists (select 1 from members where id = p_paid_by and trip_id = p_trip) then
    raise exception 'payer is not in this trip'; end if;
  select coalesce(sum((value)::bigint), 0) into total from jsonb_each_text(p_shares);
  if total <> p_amount_trip_cents then raise exception 'shares do not add up to the total'; end if;
  if exists (select 1 from jsonb_object_keys(p_shares) k
             where not exists (select 1 from members where id = k::uuid and trip_id = p_trip)) then
    raise exception 'a share belongs to someone outside this trip'; end if;

  if p_id is not null then
    update expenses set deleted_at = now() where id = p_id and trip_id = p_trip and deleted_at is null
      returning coalesce(root_id, id), recurring_id into root, rec;
    if not found then raise exception 'expense not found'; end if;
  end if;
  insert into expenses(trip_id, description, paid_by, amount_cents, currency, rate, amount_trip_cents,
                       split_mode, spent_on, category, note, items, root_id, recurring_id, client_ref)
  values (p_trip, trim(p_description), p_paid_by, p_amount_cents, upper(p_currency), p_rate, p_amount_trip_cents,
          p_mode, coalesce(p_date, current_date), coalesce(p_category, 'other'), nullif(trim(p_note), ''), p_items, root, rec, p_ref)
  returning id into eid;
  insert into expense_shares(expense_id, member_id, cents)
    select eid, k::uuid, v::bigint from jsonb_each_text(p_shares) as t(k, v);
  return eid;
end $$;

revoke all on function public.save_expense_v3 from public, anon;
grant execute on function public.save_expense_v3 to authenticated;
revoke execute on function public.save_expense_v2 from authenticated;
