-- SPDX-License-Identifier: GPL-3.0-or-later
-- Each user's library: groups, lessons, PDF books, small per-user settings (resume points),
-- and a private Storage bucket for the PDFs users choose to keep. Every row and file belongs
-- to one user; RLS lets a signed-in user reach only their own. Nothing is open to `anon`.

-- updated_at, set by the database so clients can't fake it.
create or replace function public.touch_updated_at()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;
revoke execute on function public.touch_updated_at() from public, anon, authenticated;

create table public.groups (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  id text not null check (char_length(id) between 1 and 100),
  name text not null check (char_length(name) <= 500),
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (user_id, id)
);

create table public.lessons (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  id text not null check (char_length(id) between 1 and 100),
  group_id text,
  title text not null default '' check (char_length(title) <= 1000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  -- The whole lesson (docs/lesson.schema.json); group_id and title above win over the copies in it.
  data jsonb not null check (jsonb_typeof(data) = 'object' and pg_column_size(data) <= 5242880),
  primary key (user_id, id),
  foreign key (user_id, group_id) references public.groups (user_id, id) on delete set null (group_id)
);
create index lessons_user_created_idx on public.lessons (user_id, created_at desc);
create index lessons_user_group_idx on public.lessons (user_id, group_id);

create table public.books (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  id text not null check (char_length(id) between 1 and 100),
  fingerprint text not null check (char_length(fingerprint) <= 200),
  group_id text,
  title text not null default '' check (char_length(title) <= 1000),
  has_file boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  -- Pages scanned, borders, bookmarks, last page (frontend/src/lib/books.ts Book).
  data jsonb not null check (jsonb_typeof(data) = 'object' and pg_column_size(data) <= 10485760),
  primary key (user_id, id)
);
create index books_user_fingerprint_idx on public.books (user_id, fingerprint);

create table public.user_settings (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  key text not null check (char_length(key) between 1 and 200),
  value jsonb,
  updated_at timestamptz not null default now(),
  primary key (user_id, key)
);

create trigger groups_touch before update on public.groups
  for each row execute function public.touch_updated_at();
create trigger lessons_touch before update on public.lessons
  for each row execute function public.touch_updated_at();
create trigger books_touch before update on public.books
  for each row execute function public.touch_updated_at();
create trigger user_settings_touch before update on public.user_settings
  for each row execute function public.touch_updated_at();

-- Only signed-in users reach these tables through the Data API, and only their own rows.
do $$
declare t text;
begin
  foreach t in array array['groups', 'lessons', 'books', 'user_settings'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, public', t);
    execute format('grant select, insert, update, delete on public.%I to authenticated', t);
    execute format(
      'create policy "own rows: select" on public.%I for select to authenticated
         using ((select auth.uid()) = user_id)', t);
    execute format(
      'create policy "own rows: insert" on public.%I for insert to authenticated
         with check ((select auth.uid()) = user_id)', t);
    execute format(
      'create policy "own rows: update" on public.%I for update to authenticated
         using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id)', t);
    execute format(
      'create policy "own rows: delete" on public.%I for delete to authenticated
         using ((select auth.uid()) = user_id)', t);
  end loop;
end;
$$;

-- PDFs users keep, at book-files/<user id>/<book id>.pdf. Private: read only with the owner's session.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('book-files', 'book-files', false, 52428800, array['application/pdf'])
on conflict (id) do update
  set public = false, file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

create policy "book files: owner reads" on storage.objects for select to authenticated
  using (bucket_id = 'book-files' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "book files: owner uploads" on storage.objects for insert to authenticated
  with check (bucket_id = 'book-files' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "book files: owner replaces" on storage.objects for update to authenticated
  using (bucket_id = 'book-files' and (storage.foldername(name))[1] = (select auth.uid())::text)
  with check (bucket_id = 'book-files' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "book files: owner deletes" on storage.objects for delete to authenticated
  using (bucket_id = 'book-files' and (storage.foldername(name))[1] = (select auth.uid())::text);
