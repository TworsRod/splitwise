-- Fix: the 0014 trigger read expenses-only columns on settlements rows and broke recording payments.
create or replace function public.ping_notify() returns trigger
language plpgsql security definer set search_path = public as $$
declare skip boolean := false;
begin
  if tg_table_name = 'expenses' then
    skip := (to_jsonb(new) ->> 'root_id') is not null or (to_jsonb(new) ->> 'recurring_id') is not null;
  end if;
  if skip then return new; end if;
  perform net.http_post(
    url := 'https://mugpacekqzfqrlgizufl.supabase.co/functions/v1/notify',
    headers := '{"Content-Type":"application/json"}'::jsonb,
    body := jsonb_build_object('kind', tg_table_name, 'id', new.id));
  return new;
end $$;
revoke execute on function public.ping_notify() from public, anon, authenticated;
