-- 0024: keep the free database small. Every Sunday, 4 am Singapore time (Saturday 20:00 UTC):
--  * expenses deleted more than 90 days ago are removed for good (only ones with no live version; edit history of live expenses stays),
--  * the app's error log keeps 60 days.
-- Photos of purged expenses show up as "unused" in Settings, where you can clear them.
create extension if not exists pg_cron;

create or replace function public.purge_old_trash() returns void
language sql security definer set search_path = public as $$
  delete from public.expenses x
  where x.deleted_at < now() - interval '90 days'
    and not exists (
      select 1 from public.expenses l
      where coalesce(l.root_id, l.id) = coalesce(x.root_id, x.id) and l.deleted_at is null);
  delete from public.client_errors where created_at < now() - interval '60 days';
$$;
revoke execute on function public.purge_old_trash() from public, anon, authenticated;

select cron.unschedule('purge-old-trash') where exists (select 1 from cron.job where jobname = 'purge-old-trash');
select cron.schedule('purge-old-trash', '0 20 * * 6', 'select public.purge_old_trash()');
