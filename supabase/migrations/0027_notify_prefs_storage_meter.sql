-- 0027: (a) each phone can choose which pings it gets, (b) a number for how much receipt-photo storage is used.

-- (a) notification settings, per phone. Both default to on, so nothing changes until someone switches one off.
alter table public.push_subs add column if not exists want_expenses boolean not null default true;
alter table public.push_subs add column if not exists want_payments boolean not null default true;

create function public.set_push_prefs(p_endpoint text, p_expenses boolean, p_payments boolean) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform public.require_email();
  update push_subs set want_expenses = p_expenses, want_payments = p_payments where endpoint = p_endpoint and user_id = auth.uid();
end $$;

create function public.my_push_prefs(p_endpoint text) returns table (expenses boolean, payments boolean)
language sql stable security definer set search_path = public as $$
  select want_expenses, want_payments from push_subs where endpoint = p_endpoint and user_id = auth.uid() and not off
$$;

-- (b) bytes used by all receipt photos (the free plan allows 1 GB for the whole project). Just a number, no names.
create function public.receipt_storage_bytes() returns bigint
language plpgsql stable security definer set search_path = public, storage as $$
begin
  perform public.require_email();
  return coalesce((select sum((metadata ->> 'size')::bigint) from storage.objects where bucket_id = 'receipts'), 0);
end $$;

revoke execute on function public.set_push_prefs(text, boolean, boolean), public.my_push_prefs(text), public.receipt_storage_bytes() from public, anon;
grant execute on function public.set_push_prefs(text, boolean, boolean), public.my_push_prefs(text), public.receipt_storage_bytes() to authenticated;
