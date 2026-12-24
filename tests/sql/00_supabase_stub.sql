-- Just enough of Supabase's own setup for our migrations to run on a plain Postgres.
-- Real Supabase has all of this already; this file is only used by the test runner.
create role anon nologin; create role authenticated nologin; create role service_role nologin bypassrls;
create schema auth; create schema extensions; create schema storage; create schema net;
create extension pgcrypto schema extensions;
create extension "uuid-ossp" schema extensions;
grant usage on schema public, auth, extensions to anon, authenticated, service_role;

-- who is signed in: tests set request.jwt.claims, exactly the way Supabase does
create function auth.jwt() returns jsonb language sql stable as $$ select coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb $$;
create function auth.uid() returns uuid language sql stable as $$ select nullif(auth.jwt() ->> 'sub', '')::uuid $$;
create table auth.users (id uuid primary key default gen_random_uuid(), email text, is_anonymous boolean not null default false);
grant select on auth.users to authenticated;

create table storage.buckets (id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);
create table storage.objects (id uuid primary key default gen_random_uuid(), bucket_id text, name text, metadata jsonb, owner_id text, created_at timestamptz not null default now());
alter table storage.objects enable row level security;
grant usage on schema storage to authenticated;
grant select, insert, delete on storage.objects to authenticated;
create function storage.foldername(name text) returns text[] language sql immutable as $$ select string_to_array(name, '/') $$;
create function net.http_post(url text, body jsonb default '{}', headers jsonb default '{}') returns bigint language sql as $$ select 1::bigint $$;

create publication supabase_realtime;
alter database app set search_path = "$user", public, extensions;

-- Supabase gives its API roles access to every new table in public; the migrations then take away what they don't want.
alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
alter default privileges in schema public grant all on sequences to anon, authenticated, service_role;
alter default privileges in schema public grant all on functions to anon, authenticated, service_role;
