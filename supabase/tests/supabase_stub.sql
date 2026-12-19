-- SPDX-License-Identifier: GPL-3.0-or-later
-- Just enough of Supabase (roles, auth.uid(), auth.jwt(), storage) to apply our migrations to
-- a plain local Postgres. Used by supabase/tests/run.sh only.
do $$ begin if not exists (select from pg_roles where rolname = $q$anon$q$) then create role anon nologin; create role authenticated nologin; create role service_role nologin bypassrls; end if; end $$;
create schema auth; create schema storage;
grant usage on schema auth, storage to anon, authenticated, service_role;
grant usage on schema public to service_role;
create table auth.users (id uuid primary key default gen_random_uuid(), email text,
  created_at timestamptz default now(), last_sign_in_at timestamptz, email_confirmed_at timestamptz, deleted_at timestamptz,
  raw_app_meta_data jsonb default '{}', raw_user_meta_data jsonb default '{}');
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
create function auth.jwt() returns jsonb language sql stable as $$ select coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb $$;
create table storage.buckets (id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);
create table storage.objects (id uuid primary key default gen_random_uuid(), bucket_id text, name text, owner uuid);
alter table storage.objects enable row level security;
grant select, insert, update, delete on storage.objects to authenticated;
create function storage.foldername(name text) returns text[] language sql immutable as $$ select string_to_array(name, '/') $$;
create function public.rls_auto_enable() returns void language sql as $$ select $$;
