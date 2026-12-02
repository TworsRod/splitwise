-- Writing needs an email sign-in. Anonymous visitors can still open an invite link and look at the preview.
-- (Applied to the live project; this is the same SQL.)
create function public.require_email() returns void
language plpgsql stable set search_path = public as $$
begin
  if auth.uid() is null or coalesce((auth.jwt() ->> 'is_anonymous')::boolean, false) then
    raise exception 'Sign in with your email to do this';
  end if;
end $$;
revoke execute on function public.require_email() from public, anon, authenticated;

-- puts the check at the top of every function that changes data
do $$
declare r record; def text;
begin
  for r in
    select p.oid, p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.prosecdef and p.prolang = (select oid from pg_language where lanname = 'plpgsql')
      and p.proname <> all (array['is_member','is_owner','keepalive','trip_preview','ping_notify','forget_me','save_push_sub','stop_push_sub','save_expense','save_expense_v2','require_email'])
  loop
    def := regexp_replace(pg_get_functiondef(r.oid), '\mbegin\M', E'begin\n  perform public.require_email();', 'i');
    if def = pg_get_functiondef(r.oid) then raise exception 'no begin in %', r.proname; end if;
    execute def;
  end loop;
end $$;

create policy "email sign-in needed to upload" on storage.objects as restrictive for insert to authenticated
  with check (coalesce((auth.jwt() ->> 'is_anonymous')::boolean, false) = false);
