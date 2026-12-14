-- SPDX-License-Identifier: GPL-3.0-or-later
-- Daily limits for the AI coach (docs/ai-coach.md): questions per account and for the whole
-- app, per UTC day. Counted apart from paid page reads (take_paid_read), so a busy study day
-- never blocks importing a page. Change a limit with one UPDATE:
--   update private.limits set value = 60 where name = 'coach_per_user_per_day';

insert into private.limits (name, value, note) values
  ('coach_per_user_per_day', 40, 'AI coach questions per account, per UTC day'),
  ('coach_per_day', 5000, 'AI coach questions for the whole app, per UTC day')
on conflict (name) do nothing;

create table private.coach_calls_by_user (
  day date not null,
  user_id uuid not null references auth.users (id) on delete cascade,
  count integer not null default 0,
  primary key (day, user_id)
);
create table private.coach_calls_by_day (
  day date primary key,
  count integer not null default 0
);
revoke all on private.coach_calls_by_user, private.coach_calls_by_day
  from public, anon, authenticated;

-- Called by the backend as the signed-in user (backend/app/coach/budget.py). Counts one
-- question if the account and the app both have some left today, and returns how many the
-- account has left after it; -1 when refused. A user calling it directly can only use up
-- their own questions.
create function public.take_coach_call()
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
    return -1;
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
