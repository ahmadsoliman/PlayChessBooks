-- SPDX-License-Identifier: GPL-3.0-or-later
-- Sign-up sources in the metrics dashboard. New accounts now save the referring site
-- (`referrer`) and their first page (`landing`) in user_metadata.signup_source, beside the utm_*
-- fields and `ref` (frontend/src/lib/signupSource.ts, docs/accounts.md). dashboard_stats() now:
-- - names a sign-up's source by utm_source, else ref, else referrer, else 'direct', in lower case;
--   accounts made before sources were saved at all show as 'not recorded', not 'direct';
-- - adds users.by_source_7d (the last 7 days), users.by_campaign ("source · campaign") and
--   users.by_landing (first page). Still aggregates only, service role only.
-- The rest of the function is unchanged from 20261219120000_dashboard_stats.sql.

create or replace function public.dashboard_stats(p_days integer default 30)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  with params as (
    select greatest(1, least(coalesce(p_days, 30), 365)) as days
  ),
  span as (
    select generate_series(
      (now() at time zone 'utc')::date - (select days - 1 from params),
      (now() at time zone 'utc')::date,
      interval '1 day'
    )::date as day
  ),
  users as (
    select u.id, u.created_at, u.last_sign_in_at, u.email_confirmed_at,
      coalesce(u.raw_app_meta_data ->> 'provider', 'email') as provider,
      case when u.raw_user_meta_data ? 'signup_source' then lower(coalesce(
        nullif(u.raw_user_meta_data -> 'signup_source' ->> 'utm_source', ''),
        nullif(u.raw_user_meta_data -> 'signup_source' ->> 'ref', ''),
        nullif(u.raw_user_meta_data -> 'signup_source' ->> 'referrer', ''),
        'direct'
      )) else 'not recorded' end as source,
      nullif(u.raw_user_meta_data -> 'signup_source' ->> 'utm_campaign', '') as campaign,
      nullif(u.raw_user_meta_data -> 'signup_source' ->> 'landing', '') as landing
    from auth.users u
    where u.deleted_at is null
  ),
  free_users as (
    select f.lessons from private.free_usage f where f.key like 'user:%'
  ),
  lesson_owners as (
    select l.user_id, count(*) as n from public.lessons l group by l.user_id
  )
  select jsonb_build_object(
    'generated_at', now(),
    'days', (select days from params),
    'users', jsonb_build_object(
      'total', (select count(*) from users),
      'confirmed', (select count(*) from users where email_confirmed_at is not null),
      'new_today', (select count(*) from users where created_at >= date_trunc('day', now() at time zone 'utc') at time zone 'utc'),
      'new_7d', (select count(*) from users where created_at > now() - interval '7 days'),
      'new_30d', (select count(*) from users where created_at > now() - interval '30 days'),
      'active_1d', (select count(*) from users where last_sign_in_at > now() - interval '1 day'),
      'active_7d', (select count(*) from users where last_sign_in_at > now() - interval '7 days'),
      'active_30d', (select count(*) from users where last_sign_in_at > now() - interval '30 days'),
      'with_lessons', (select count(*) from lesson_owners),
      'with_books', (select count(distinct b.user_id) from public.books b),
      'by_provider', (select coalesce(jsonb_object_agg(provider, n), '{}') from (select provider, count(*) n from users group by 1) p),
      'by_source', (select coalesce(jsonb_object_agg(source, n), '{}') from (select source, count(*) n from users group by 1 order by 2 desc limit 12) s),
      'by_source_7d', (select coalesce(jsonb_object_agg(source, n), '{}') from (select source, count(*) n from users where created_at > now() - interval '7 days' group by 1 order by 2 desc limit 12) s),
      'by_campaign', (select coalesce(jsonb_object_agg(k, n), '{}') from (select source || ' · ' || campaign k, count(*) n from users where campaign is not null group by 1 order by 2 desc limit 12) s),
      'by_landing', (select coalesce(jsonb_object_agg(landing, n), '{}') from (select landing, count(*) n from users where landing is not null group by 1 order by 2 desc limit 12) s)
    ),
    'content', jsonb_build_object(
      'lessons', (select count(*) from public.lessons),
      'free_lessons', (select count(*) from public.lessons where free),
      'books', (select count(*) from public.books),
      'books_with_file', (select count(*) from public.books where has_file),
      'groups', (select count(*) from public.groups),
      'lessons_per_owner_avg', (select round(avg(n), 1) from lesson_owners),
      'lessons_per_owner_max', (select max(n) from lesson_owners)
    ),
    'free_tier', jsonb_build_object(
      'limit', (select value from private.limits where name = 'free_lessons_per_account'),
      'used_0', (select count(*) from users) - (select count(*) from free_users where lessons > 0),
      'used_1', (select count(*) from free_users where lessons = 1),
      'used_2', (select count(*) from free_users where lessons = 2),
      'used_all', (select count(*) from free_users where lessons >= coalesce((select value from private.limits where name = 'free_lessons_per_account'), 3))
    ),
    'billing', jsonb_build_object(
      'enabled', (select value = 1 from private.limits where name = 'billing_enabled'),
      'by_status', (select coalesce(jsonb_object_agg(status, n), '{}') from (select status, count(*) n from public.subscriptions group by 1) s),
      'by_interval', (select coalesce(jsonb_object_agg(coalesce(billing_interval, 'unknown'), n), '{}') from (select billing_interval, count(*) n from public.subscriptions where status in ('trialing', 'active', 'past_due') group by 1) s),
      'ever_trialed', (select count(*) from public.subscriptions where had_trial),
      'trials_ending_7d', (select count(*) from public.subscriptions where status = 'trialing' and trial_ends_at between now() and now() + interval '7 days'),
      'canceling', (select count(*) from public.subscriptions where cancel_at_period_end and status in ('trialing', 'active')),
      'paid_after_trial', (select count(*) from public.subscriptions where had_trial and status in ('active', 'past_due')),
      'grants_active', (select count(*) from private.grants where until is null or until > now()),
      'events_30d', (select coalesce(jsonb_object_agg(event_type, n), '{}') from (select event_type, count(*) n from private.billing_events where occurred_at > now() - interval '30 days' group by 1) e)
    ),
    'ai', jsonb_build_object(
      'page_reads_today', (select coalesce(sum(count), 0) from private.paid_reads_by_user where day = (now() at time zone 'utc')::date),
      'page_reads_month', (select coalesce(sum(count), 0) from private.paid_reads_by_user_month where month = date_trunc('month', now() at time zone 'utc')::date),
      'page_readers_month', (select count(*) from private.paid_reads_by_user_month where month = date_trunc('month', now() at time zone 'utc')::date),
      'page_reads_max_user_month', (select coalesce(max(count), 0) from private.paid_reads_by_user_month where month = date_trunc('month', now() at time zone 'utc')::date),
      'monthly_page_limit', (select value from private.limits where name = 'paid_reads_per_user_per_month'),
      'coach_today', (select coalesce(sum(count), 0) from private.coach_calls_by_day where day = (now() at time zone 'utc')::date),
      'by_reader', (select coalesce(jsonb_object_agg(reader, n), '{}') from (select reader, sum(count) n from private.paid_reads_by_reader where day > (now() at time zone 'utc')::date - (select days from params) group by 1) r)
    ),
    'daily', (
      select coalesce(jsonb_agg(jsonb_build_object(
        'day', s.day,
        'signups', (select count(*) from users u where (u.created_at at time zone 'utc')::date = s.day),
        'last_sign_ins', (select count(*) from users u where (u.last_sign_in_at at time zone 'utc')::date = s.day),
        'lessons', (select count(*) from public.lessons l where (l.created_at at time zone 'utc')::date = s.day),
        'books', (select count(*) from public.books b where (b.created_at at time zone 'utc')::date = s.day),
        'trials', (select count(*) from public.subscriptions x where (x.created_at at time zone 'utc')::date = s.day),
        'page_reads', (select coalesce(sum(r.count), 0) from private.paid_reads_by_user r where r.day = s.day),
        'coach_calls', (select coalesce(sum(c.count), 0) from private.coach_calls_by_day c where c.day = s.day),
        'users_total', (select count(*) from users u where (u.created_at at time zone 'utc')::date <= s.day)
      ) order by s.day), '[]')
      from span s
    )
  );
$$;

revoke all on function public.dashboard_stats(integer) from public, anon, authenticated;
grant execute on function public.dashboard_stats(integer) to service_role;

comment on function public.dashboard_stats(integer) is
  'Aggregates for the owner''s metrics dashboard (dashboard/README.md). Service role only.';
