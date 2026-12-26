-- SPDX-License-Identifier: GPL-3.0-or-later
-- "Read the text again" in the move review: the AI reads a lesson's page a second time, once
-- per lesson, for good (docs/billing.md).
--
-- public.take_page_reread() is take_page_read() for that second reading. The backend makes a
-- random p_run for each reading; the first run to count a page takes the lesson's re-read, and
-- any other run is refused with -4. One reading may count several pages (a lesson over several
-- photos, a second reader), all with the same run. It answers like take_page_read(), plus:
--   -4 this lesson was already read again, -5 no such lesson in the account.
-- A re-read counts as a page, like any other: against the day, the month and, without a plan,
-- the free page reads. It uses no free lesson, so the last free lesson can be read again too;
-- without a plan only free lessons can.
-- Rows stay when the lesson is deleted: saving one again under the same id gives no new re-read.
--
-- Apply before or after the backend that calls it: until then only the new button fails.

create table private.page_rereads (
  user_id uuid not null references auth.users (id) on delete cascade,
  lesson_id text not null,
  run uuid not null,
  created_at timestamptz not null default now(),
  primary key (user_id, lesson_id)
);
revoke all on private.page_rereads from public, anon, authenticated;

-- One free page read for a lesson that already exists: as take_free(uid, 'read'), without
-- asking for a free lesson that is still unused.
create function private.take_free_reread(p_uid uuid)
returns boolean
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  keys text[] := private.free_keys(p_uid);
  k text;
  used_reads integer;
begin
  foreach k in array keys loop
    insert into private.free_usage (key) values (k) on conflict do nothing;
  end loop;
  perform 1 from private.free_usage where key = any(keys) order by key for update;
  select max(page_reads) into used_reads from private.free_usage where key = any(keys);
  if used_reads >= private.limit_of('free_page_reads_per_account') then
    return false;
  end if;
  update private.free_usage set page_reads = used_reads + 1, updated_at = now()
    where key = any(keys);
  return true;
end;
$$;
revoke execute on function private.take_free_reread(uuid) from public, anon, authenticated;

create function public.take_page_reread(
  p_reader text, p_lesson_id text, p_run uuid, p_new_page boolean default true
)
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
  lesson_free boolean;
  taken_by uuid;
  used integer;
  used_month integer;
  used_reader integer;
begin
  if uid is null or coalesce((auth.jwt() ->> 'is_anonymous')::boolean, false) then
    return -3;
  end if;
  if p_reader is null or p_reader not in ('llamaparse', 'gemini', 'google_ocr')
     or p_run is null then
    return -1;
  end if;
  select l.free into lesson_free from public.lessons l
    where l.user_id = uid and l.id = p_lesson_id;
  if not found then
    return -5;
  end if;
  select r.run into taken_by from private.page_rereads r
    where r.user_id = uid and r.lesson_id = p_lesson_id;
  if taken_by <> p_run then
    return -4;
  end if;
  paid := private.has_access(uid);
  if not paid and not lesson_free then
    return -2;
  end if;

  -- The account's row for today is locked first, so two readings started at once take turns.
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

  -- Within the limits: this run takes the lesson's one re-read, unless another just did.
  insert into private.page_rereads (user_id, lesson_id, run) values (uid, p_lesson_id, p_run)
    on conflict do nothing;
  select r.run into taken_by from private.page_rereads r
    where r.user_id = uid and r.lesson_id = p_lesson_id;
  if taken_by <> p_run then
    return -4;
  end if;

  if not paid and p_new_page and not private.take_free_reread(uid) then
    -- Nothing was read: the lesson keeps its re-read for when there is a plan.
    if not exists (
      select 1 from private.page_rereads r
      where r.user_id = uid and r.lesson_id = p_lesson_id and r.created_at < now()
    ) then
      delete from private.page_rereads r where r.user_id = uid and r.lesson_id = p_lesson_id;
    end if;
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
revoke execute on function public.take_page_reread(text, text, uuid, boolean) from public, anon;
grant execute on function public.take_page_reread(text, text, uuid, boolean) to authenticated;
