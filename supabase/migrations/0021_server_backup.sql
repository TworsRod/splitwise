-- A read-only export of everything, for the daily Drive backup (scripts/drive-backup.gs).
-- No database password or service key leaves Supabase: the Google script holds a long random secret,
-- and only its SHA-256 fingerprint is stored here. Wrong secret = nothing returned.
create table public.backup_keys (
  hash text primary key,
  created_at timestamptz not null default now()
);
alter table public.backup_keys enable row level security; -- no policies: only the SQL editor and the function below can touch it

create function public.export_backup(p_secret text) returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if length(coalesce(p_secret, '')) < 32
     or not exists (select 1 from backup_keys where hash = encode(sha256(convert_to(p_secret, 'utf8')), 'hex')) then
    perform pg_sleep(1); -- slows down anyone guessing
    raise exception 'not allowed';
  end if;
  return jsonb_build_object(
    'exported_at', now(), 'app', 'trip-expenses-server-backup',
    'trips', (select coalesce(jsonb_agg(to_jsonb(t)), '[]') from trips t),
    'members', (select coalesce(jsonb_agg(to_jsonb(m)), '[]') from members m),
    'expenses', (select coalesce(jsonb_agg(to_jsonb(e)
        || jsonb_build_object(
             'expense_shares', (select coalesce(jsonb_agg(jsonb_build_object('member_id', s.member_id, 'cents', s.cents)), '[]') from expense_shares s where s.expense_id = e.id),
             'expense_payers', (select coalesce(jsonb_agg(jsonb_build_object('member_id', p.member_id, 'cents', p.cents)), '[]') from expense_payers p where p.expense_id = e.id))), '[]') from expenses e),
    'settlements', (select coalesce(jsonb_agg(to_jsonb(x)), '[]') from settlements x),
    'comments', (select coalesce(jsonb_agg(to_jsonb(c)), '[]') from expense_comments c),
    'recurring', (select coalesce(jsonb_agg(to_jsonb(r)), '[]') from recurring_expenses r));
end $$;
revoke all on function public.export_backup(text) from public;
grant execute on function public.export_backup(text) to anon, authenticated;
