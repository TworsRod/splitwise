-- Free web push: phones subscribe, a trigger pings the "notify" edge function, which sends the push.
create extension if not exists pg_net with schema extensions;

create table public.push_keys (id int primary key default 1 check (id = 1), public_key text not null, private_key text not null);
create table public.push_subs (
  endpoint text primary key, user_id uuid not null, p256dh text not null, auth text not null,
  off boolean not null default false, created_at timestamptz not null default now()
);
create table public.push_log (kind text not null, ref uuid not null, primary key (kind, ref));
alter table public.push_keys enable row level security;
alter table public.push_subs enable row level security;
alter table public.push_log enable row level security;
revoke all on public.push_keys, public.push_subs, public.push_log from anon, authenticated;

create function public.save_push_sub(p_endpoint text, p_p256dh text, p_auth text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'sign in first'; end if;
  insert into push_subs (endpoint, user_id, p256dh, auth) values (p_endpoint, auth.uid(), p_p256dh, p_auth)
  on conflict (endpoint) do update set user_id = auth.uid(), p256dh = p_p256dh, auth = p_auth, off = false;
end $$;

create function public.stop_push_sub(p_endpoint text) returns void
language sql security definer set search_path = public as $$
  update push_subs set off = true where endpoint = p_endpoint and user_id = auth.uid();
$$;

revoke execute on function public.save_push_sub, public.stop_push_sub from public, anon;
grant execute on function public.save_push_sub, public.stop_push_sub to authenticated;

create function public.ping_notify() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  -- edits (root_id set) and repeating-expense catch-up rows stay quiet
  if tg_table_name = 'expenses' and (new.root_id is not null or new.recurring_id is not null) then return new; end if;
  perform net.http_post(
    url := 'https://mugpacekqzfqrlgizufl.supabase.co/functions/v1/notify',
    headers := '{"Content-Type":"application/json"}'::jsonb,
    body := jsonb_build_object('kind', tg_table_name, 'id', new.id));
  return new;
end $$;

create trigger expenses_ping after insert on public.expenses for each row execute function public.ping_notify();
create trigger settlements_ping after insert on public.settlements for each row execute function public.ping_notify();
