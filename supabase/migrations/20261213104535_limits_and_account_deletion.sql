-- SPDX-License-Identifier: GPL-3.0-or-later
-- Limits that keep one account from running up costs or filling the project, and a way for
-- users to delete their own account (audit 2026-12-12: S2, S7, S8, S10).
--
-- Every number lives in private.limits, so it can be changed with one UPDATE:
--   update private.limits set value = 60 where name = 'paid_reads_per_user_per_day';
-- The `private` schema is not exposed through the Data API.

create schema if not exists private;
revoke all on schema private from public, anon, authenticated;

create table private.limits (
  name text primary key,
  value bigint not null check (value >= 0),
  note text not null default ''
);
revoke all on private.limits from public, anon, authenticated;

insert into private.limits (name, value, note) values
  ('paid_reads_per_user_per_day', 40, 'LlamaParse and Gemini reads together, per account, per UTC day'),
  ('llamaparse_per_day', 300, 'LlamaParse pages for the whole app, per UTC day'),
  ('gemini_per_day', 2000, 'Gemini calls for the whole app, per UTC day'),
  ('lessons_per_user', 5000, 'rows in public.lessons per account'),
  ('books_per_user', 500, 'rows in public.books per account'),
  ('groups_per_user', 1000, 'rows in public.groups per account'),
  ('settings_per_user', 10000, 'rows in public.user_settings per account'),
  ('library_bytes_per_user', 104857600, 'lessons and books data together, per account (100 MB)'),
  ('book_files_per_user', 10, 'PDFs kept in the book-files bucket per account')
on conflict (name) do nothing;

create function private.limit_of(p_name text)
returns bigint
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((select value from private.limits where name = p_name), 0)
$$;
revoke execute on function private.limit_of(text) from public, anon, authenticated;

-- S2: paid reads are counted here, so restarts and deploys of the backend don't reset them.
create table private.paid_reads_by_user (
  day date not null,
  user_id uuid not null references auth.users (id) on delete cascade,
  count integer not null default 0,
  primary key (day, user_id)
);
create table private.paid_reads_by_reader (
  day date not null,
  reader text not null,
  count integer not null default 0,
  primary key (day, reader)
);
revoke all on private.paid_reads_by_user, private.paid_reads_by_reader
  from public, anon, authenticated;

-- Called by the backend as the signed-in user (backend/app/providers/budget.py). Counts one
-- read by p_reader if the account and the reader both have budget left today. A user calling
-- it directly can only use up their own budget, never read anything.
create function public.take_paid_read(p_reader text)
returns boolean
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  today date := (now() at time zone 'utc')::date;
  per_user bigint := private.limit_of('paid_reads_per_user_per_day');
  per_reader bigint := private.limit_of(p_reader || '_per_day');
  used integer;
begin
  if uid is null or coalesce((auth.jwt() ->> 'is_anonymous')::boolean, false) then
    return false;
  end if;
  if p_reader not in ('llamaparse', 'gemini') then
    return false;
  end if;

  insert into private.paid_reads_by_user (day, user_id) values (today, uid)
    on conflict do nothing;
  select count into used from private.paid_reads_by_user
    where day = today and user_id = uid for update;
  if used >= per_user then
    return false;
  end if;

  insert into private.paid_reads_by_reader (day, reader) values (today, p_reader)
    on conflict do nothing;
  select count into used from private.paid_reads_by_reader
    where day = today and reader = p_reader for update;
  if used >= per_reader then
    return false;
  end if;

  update private.paid_reads_by_user set count = count + 1 where day = today and user_id = uid;
  update private.paid_reads_by_reader set count = count + 1 where day = today and reader = p_reader;
  return true;
end;
$$;
revoke execute on function public.take_paid_read(text) from public, anon;
grant execute on function public.take_paid_read(text) to authenticated;

-- S7: per-account quotas on the library tables. Errors start with QUOTA_EXCEEDED so the app
-- can show a clear message.
-- Arguments: the limit's name, then the key column next to user_id. The app saves with
-- upserts, so a row that already exists (an update in disguise) is never refused.
create function private.enforce_row_quota()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  n bigint;
  cap bigint := private.limit_of(tg_argv[0]);
  exists_already boolean;
begin
  execute format('select exists (select 1 from public.%I where user_id = $1 and %I = $2)',
                 tg_table_name, tg_argv[1])
    into exists_already using new.user_id, to_jsonb(new) ->> tg_argv[1];
  if exists_already then
    return new;
  end if;
  execute format('select count(*) from public.%I where user_id = $1', tg_table_name)
    into n using new.user_id;
  if n >= cap then
    raise exception 'QUOTA_EXCEEDED: your library is full (% of % %).', n, cap, tg_table_name
      using errcode = 'P0001';
  end if;
  return new;
end;
$$;
revoke execute on function private.enforce_row_quota() from public, anon, authenticated;

-- Lessons and books data together. On an upsert of an existing row (INSERT ... ON CONFLICT),
-- the stored copy is replaced, so it is not counted twice.
create function private.enforce_library_bytes()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  used bigint;
  replaced bigint;
  cap bigint := private.limit_of('library_bytes_per_user');
begin
  if tg_op = 'UPDATE' and new.data is not distinct from old.data then
    return new;
  end if;
  select coalesce((select sum(pg_column_size(data)) from public.lessons where user_id = new.user_id), 0)
       + coalesce((select sum(pg_column_size(data)) from public.books where user_id = new.user_id), 0)
    into used;
  if tg_op = 'UPDATE' then
    replaced := pg_column_size(old.data);
  else
    execute format('select pg_column_size(data) from public.%I where user_id = $1 and id = $2',
                   tg_table_name)
      into replaced using new.user_id, new.id;
  end if;
  used := used - coalesce(replaced, 0) + pg_column_size(new.data);
  if used > cap then
    raise exception 'QUOTA_EXCEEDED: your library is full (% MB of % MB).',
      used / 1048576, cap / 1048576
      using errcode = 'P0001';
  end if;
  return new;
end;
$$;
revoke execute on function private.enforce_library_bytes() from public, anon, authenticated;

create trigger lessons_quota before insert on public.lessons
  for each row execute function private.enforce_row_quota('lessons_per_user', 'id');
create trigger books_quota before insert on public.books
  for each row execute function private.enforce_row_quota('books_per_user', 'id');
create trigger groups_quota before insert on public.groups
  for each row execute function private.enforce_row_quota('groups_per_user', 'id');
create trigger user_settings_quota before insert on public.user_settings
  for each row execute function private.enforce_row_quota('settings_per_user', 'key');
create trigger lessons_bytes before insert or update of data on public.lessons
  for each row execute function private.enforce_library_bytes();
create trigger books_bytes before insert or update of data on public.books
  for each row execute function private.enforce_library_bytes();

-- Small settings only (reading positions): 16 KB a value.
alter table public.user_settings
  add constraint user_settings_value_size check (value is null or pg_column_size(value) <= 16384);

-- At most book_files_per_user PDFs per account. Replacing a file already there is allowed.
create function private.can_keep_book_file(p_name text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select (
    select count(*) from storage.objects
    where bucket_id = 'book-files'
      and (storage.foldername(name))[1] = (select auth.uid())::text
      and name <> p_name
  ) < private.limit_of('book_files_per_user')
$$;
revoke execute on function private.can_keep_book_file(text) from public, anon;
grant usage on schema private to authenticated;
grant execute on function private.can_keep_book_file(text) to authenticated;

drop policy "book files: owner uploads" on storage.objects;
create policy "book files: owner uploads" on storage.objects for insert to authenticated
  with check (
    bucket_id = 'book-files'
    and (storage.foldername(name))[1] = (select auth.uid())::text
    and private.can_keep_book_file(name)
  );

-- S8: users delete their own account. The app first removes the user's kept PDFs through the
-- Storage API (files can't be deleted with SQL); rows in the library tables and the paid-read
-- counts go with the user (on delete cascade).
create function public.delete_my_account()
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
begin
  if uid is null then
    raise exception 'Not signed in.' using errcode = '28000';
  end if;
  if exists (
    select 1 from storage.objects
    where bucket_id = 'book-files' and (storage.foldername(name))[1] = uid::text
  ) then
    raise exception 'FILES_REMAIN: delete the kept PDFs first.' using errcode = 'P0001';
  end if;
  delete from auth.users where id = uid;
end;
$$;
revoke execute on function public.delete_my_account() from public, anon;
grant execute on function public.delete_my_account() to authenticated;

-- S10: app users need only select, insert, update and delete. TRUNCATE would skip RLS.
revoke truncate, trigger, references
  on public.groups, public.lessons, public.books, public.user_settings
  from authenticated, anon;
-- Tables created later in public no longer get every privilege by default.
alter default privileges in schema public revoke truncate, trigger, references on tables
  from authenticated, anon;
