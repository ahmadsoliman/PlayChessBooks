-- SPDX-License-Identifier: GPL-3.0-or-later
-- take_coach_call() answered -1 for three different refusals: the daily limit, an account
-- without access (no free week or subscription) and a caller who isn't signed in. The backend
-- logged all three as DAILY_LIMIT_REACHED, so the limit alert fired for new accounts that had
-- only not started a free week. Each refusal now has its own answer:
--   -1  a daily limit is reached (per account or for the whole app), as before
--   -2  the account has no access (private.has_access)
--   -3  no signed-in account (no user, or an anonymous one)
-- A backend that still treats every negative answer as the limit keeps working.

create or replace function public.take_coach_call()
returns integer
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  today date := (now() at time zone 'utc')::date;
  per_user bigint := private.limit_of('coach_per_user_per_day');
  per_day bigint := private.limit_of('coach_per_day');
  used integer;
  used_all integer;
begin
  if uid is null or coalesce((auth.jwt() ->> 'is_anonymous')::boolean, false) then
    return -3;
  end if;
  if not private.has_access(uid) then
    return -2;
  end if;

  insert into private.coach_calls_by_user (day, user_id) values (today, uid)
    on conflict do nothing;
  select count into used from private.coach_calls_by_user
    where day = today and user_id = uid for update;
  if used >= per_user then
    return -1;
  end if;

  insert into private.coach_calls_by_day (day) values (today) on conflict do nothing;
  select count into used_all from private.coach_calls_by_day where day = today for update;
  if used_all >= per_day then
    return -1;
  end if;

  update private.coach_calls_by_user set count = count + 1 where day = today and user_id = uid;
  update private.coach_calls_by_day set count = count + 1 where day = today;
  return (per_user - used - 1)::integer;
end;
$$;
revoke execute on function public.take_coach_call() from public, anon;
grant execute on function public.take_coach_call() to authenticated;
