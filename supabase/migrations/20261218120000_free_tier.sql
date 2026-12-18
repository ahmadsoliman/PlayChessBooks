-- SPDX-License-Identifier: GPL-3.0-or-later
-- The free tier (docs/billing.md). Every signed-in account may use everything except making
-- lessons, Study mode and the AI coach: opening PDF books, the board editor, analysis and play
-- against the computer, groups. Making lessons needs a free week, a subscription or a grant,
-- except for 3 free lessons per person, for good.
--
-- What changes:
--   * Books and groups: anyone signed in may write them (the triggers that refused NO_ACCESS go),
--     and keep PDFs in their account (the storage policy no longer asks for access).
--   * Lessons: a new lesson from an account without access uses one of its free lessons and is
--     marked `free` (Study mode stays open on it). With none left the insert is refused with
--     FREE_LESSONS_USED. Updates, reads and deletes never need access.
--   * Page reads (the AI readers behind making a lesson): without access, only while a free
--     lesson is left, and at most free_page_reads_per_account pages, for good. A new function
--     public.take_page_read() says why a read is refused, like take_coach_call():
--       >= 0 allowed (reads left today), -1 a daily limit, -2 no access and no free lessons or
--       free reads left, -3 not signed in. take_paid_read() stays for a backend not yet updated.
--   * public.my_access() gains free_lessons_left and free_lesson_ids at the end.
--   * The coach is unchanged: it needs access (take_coach_call answers -2 without it).
--
-- So the free lessons can't be had again and again, they are counted per account and per
-- mailbox: the email address lowercased, without a "+tag", without dots for Gmail and with
-- googlemail.com read as gmail.com, then hashed (private.free_usage keeps the hash, never the
-- address). Deleting the account and signing up again with the same address (or an alias of
-- it), or changing the account's email, doesn't give 3 more. Deleting a free lesson doesn't
-- give it back.

insert into private.limits (name, value, note) values
  ('free_lessons_per_account', 3,
   'lessons a person may make without a free week, subscription or grant, for good (per account and per mailbox)'),
  ('free_page_reads_per_account', 15,
   'AI page reads for those free lessons, for good (per account and per mailbox)')
on conflict (name) do nothing;

-- Free lessons and page reads used. Two rows per person, kept equal: 'user:<account id>' and
-- 'email:<sha256 of the normalized address>'. They stay when the account is deleted, so the
-- same mailbox doesn't start again; they hold no email address.
create table private.free_usage (
  key text primary key,
  lessons integer not null default 0 check (lessons >= 0),
  page_reads integer not null default 0 check (page_reads >= 0),
  updated_at timestamptz not null default now()
);
revoke all on private.free_usage from public, anon, authenticated;

-- One mailbox, however it is written: lowercased, no "+tag", Gmail without dots.
create function private.email_key(p_email text)
returns text
language plpgsql
immutable
set search_path = ''
as $$
declare
  e text := lower(btrim(coalesce(p_email, '')));
  local text := substring(e from '^(.*)@[^@]*$');
  domain text := rtrim(substring(e from '@([^@]*)$'), '.');
begin
  if local is null or domain is null or local = '' or domain = '' then
    return null;
  end if;
  if domain = 'googlemail.com' then
    domain := 'gmail.com';
  end if;
  local := split_part(local, '+', 1);
  if domain = 'gmail.com' then
    local := replace(local, '.', '');
  end if;
  if local = '' then
    return null;
  end if;
  return 'email:' || encode(sha256(convert_to(local || '@' || domain, 'UTF8')), 'hex');
end;
$$;
revoke execute on function private.email_key(text) from public, anon, authenticated;

create function private.free_keys(p_uid uuid)
returns text[]
language sql
stable
security definer
set search_path = ''
as $$
  select array_remove(array[
    'user:' || p_uid::text,
    private.email_key((select u.email from auth.users u where u.id = p_uid))
  ], null)
$$;
revoke execute on function private.free_keys(uuid) from public, anon, authenticated;

-- What a person has used: the most any of their keys says.
create function private.free_used(p_uid uuid, out lessons integer, out page_reads integer)
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(max(f.lessons), 0), coalesce(max(f.page_reads), 0)
  from private.free_usage f
  where f.key = any(private.free_keys(p_uid))
$$;
revoke execute on function private.free_used(uuid) from public, anon, authenticated;

create function private.free_lessons_left(p_uid uuid)
returns integer
language sql
stable
security definer
set search_path = ''
as $$
  select greatest(0, private.limit_of('free_lessons_per_account') - (private.free_used(p_uid)).lessons)::integer
$$;
revoke execute on function private.free_lessons_left(uuid) from public, anon, authenticated;

-- Uses one free lesson ('lesson') or one free page read ('read') if one is left, and says
-- whether it did. A page read needs a free lesson left too. Every key of the person is locked
-- and set to the new count, so two requests at once can't both take the last one.
create function private.take_free(p_uid uuid, p_what text)
returns boolean
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  keys text[] := private.free_keys(p_uid);
  k text;
  used_lessons integer;
  used_reads integer;
begin
  if p_uid is null or p_what not in ('lesson', 'read') then
    return false;
  end if;
  foreach k in array keys loop
    insert into private.free_usage (key) values (k) on conflict do nothing;
  end loop;
  perform 1 from private.free_usage where key = any(keys) order by key for update;
  select max(lessons), max(page_reads) into used_lessons, used_reads
    from private.free_usage where key = any(keys);
  if used_lessons >= private.limit_of('free_lessons_per_account') then
    return false;
  end if;
  if p_what = 'read' then
    if used_reads >= private.limit_of('free_page_reads_per_account') then
      return false;
    end if;
    used_reads := used_reads + 1;
  else
    used_lessons := used_lessons + 1;
  end if;
  update private.free_usage
    set lessons = used_lessons, page_reads = used_reads, updated_at = now()
    where key = any(keys);
  return true;
end;
$$;
revoke execute on function private.take_free(uuid, text) from public, anon, authenticated;

-- Books and groups are free: no access check on writes.
drop trigger books_access on public.books;
drop trigger groups_access on public.groups;

-- Keeping PDFs in the account is free too (the limit on the number of files stays).
drop policy "book files: owner uploads" on storage.objects;
create policy "book files: owner uploads" on storage.objects for insert to authenticated
  with check (
    bucket_id = 'book-files'
    and (storage.foldername(name))[1] = (select auth.uid())::text
    and private.can_keep_book_file(name)
  );
drop function private.can_upload_book_file();

-- Lessons made with a free lesson: Study mode stays open on them without access. Only this
-- migration's trigger sets it; users can't.
alter table public.lessons add column free boolean not null default false;

drop trigger lessons_access on public.lessons;

create function private.lesson_access()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
begin
  if tg_op = 'UPDATE' then
    new.free := old.free;
    return new;
  end if;
  -- Service role and maintenance (no user in the request) are not checked.
  if uid is null then
    return new;
  end if;
  new.free := false;
  -- The app saves with upserts: one that hits an existing lesson is an update in disguise
  -- (the update trigger then keeps its flag), so it uses nothing.
  if exists (select 1 from public.lessons l where l.user_id = new.user_id and l.id = new.id) then
    return new;
  end if;
  if private.has_access(uid) then
    return new;
  end if;
  -- Anonymous sessions (no mailbox to count against) get no free lessons.
  if not coalesce((auth.jwt() ->> 'is_anonymous')::boolean, false)
     and private.take_free(uid, 'lesson') then
    new.free := true;
    return new;
  end if;
  raise exception 'FREE_LESSONS_USED: you have used your % free lessons.',
    private.limit_of('free_lessons_per_account')
    using errcode = 'P0001';
end;
$$;
revoke execute on function private.lesson_access() from public, anon, authenticated;

create trigger lessons_access before insert or update on public.lessons
  for each row execute function private.lesson_access();

-- Page reads: as in 20261214170000_billing_access.sql, but an account without access may
-- read with its free lessons, and the answer says why a read is refused (see the top).
create function public.take_page_read(p_reader text, p_new_page boolean default true)
returns integer
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  today date := (now() at time zone 'utc')::date;
  this_month date := date_trunc('month', now() at time zone 'utc')::date;
  per_user bigint := private.limit_of('paid_reads_per_user_per_day');
  per_month bigint := private.limit_of('paid_reads_per_user_per_month');
  per_reader bigint := private.limit_of(p_reader || '_per_day');
  paid boolean;
  used integer;
  used_month integer;
  used_reader integer;
begin
  if uid is null or coalesce((auth.jwt() ->> 'is_anonymous')::boolean, false) then
    return -3;
  end if;
  if p_reader not in ('llamaparse', 'gemini', 'google_ocr') then
    return -1;
  end if;
  paid := private.has_access(uid);
  if not paid then
    select f.lessons, f.page_reads into used, used_month from private.free_used(uid) f;
    if used >= private.limit_of('free_lessons_per_account')
       or (p_new_page and used_month >= private.limit_of('free_page_reads_per_account')) then
      return -2;
    end if;
  end if;

  insert into private.paid_reads_by_user (day, user_id) values (today, uid)
    on conflict do nothing;
  select count into used from private.paid_reads_by_user
    where day = today and user_id = uid for update;
  if used >= per_user then
    return -1;
  end if;

  insert into private.paid_reads_by_user_month (month, user_id) values (this_month, uid)
    on conflict do nothing;
  select count into used_month from private.paid_reads_by_user_month
    where month = this_month and user_id = uid for update;
  if p_new_page and used_month >= per_month then
    return -1;
  end if;

  insert into private.paid_reads_by_reader (day, reader) values (today, p_reader)
    on conflict do nothing;
  select count into used_reader from private.paid_reads_by_reader
    where day = today and reader = p_reader for update;
  if used_reader >= per_reader then
    return -1;
  end if;

  -- Without access, a new page uses one of the free reads (checked again under the lock).
  if not paid and p_new_page and not private.take_free(uid, 'read') then
    return -2;
  end if;

  update private.paid_reads_by_user set count = count + 1 where day = today and user_id = uid;
  if p_new_page then
    update private.paid_reads_by_user_month set count = count + 1
      where month = this_month and user_id = uid;
  end if;
  update private.paid_reads_by_reader set count = count + 1 where day = today and reader = p_reader;
  return (per_user - used - 1)::integer;
end;
$$;
revoke execute on function public.take_page_read(text, boolean) from public, anon;
grant execute on function public.take_page_read(text, boolean) to authenticated;

-- The older yes/no answer, for a backend that still calls it.
create or replace function public.take_paid_read(p_reader text, p_new_page boolean default true)
returns boolean
language sql
volatile
security definer
set search_path = ''
as $$
  select public.take_page_read(p_reader, p_new_page) >= 0
$$;
revoke execute on function public.take_paid_read(text, boolean) from public, anon;
grant execute on function public.take_paid_read(text, boolean) to authenticated;

-- my_access() with the free lessons at the end (its first columns as before).
drop function public.my_access();
create function public.my_access()
returns table (
  has_access boolean,
  status text,
  trial_ends_at timestamptz,
  current_period_end timestamptz,
  cancel_at_period_end boolean,
  "interval" text,
  free_lessons_left integer,
  free_lesson_ids text[]
)
language sql
stable
security definer
set search_path = ''
as $$
  select
    private.has_access(u.uid),
    case
      when exists (
        select 1 from private.grants g
        where g.user_id = u.uid and (g.until is null or g.until > now())
      ) then 'granted'
      when s.status is null then 'none'
      when s.status = 'paused' then 'canceled'
      else s.status
    end,
    s.trial_ends_at,
    s.current_period_end,
    coalesce(s.cancel_at_period_end, false),
    s.billing_interval,
    private.free_lessons_left(u.uid),
    coalesce(
      (select array_agg(l.id order by l.created_at) from public.lessons l
        where l.user_id = u.uid and l.free),
      '{}'::text[]
    )
  from (select auth.uid() as uid) u
  left join public.subscriptions s on s.user_id = u.uid
  where u.uid is not null
$$;
revoke execute on function public.my_access() from public, anon;
grant execute on function public.my_access() to authenticated;
