-- SPDX-License-Identifier: GPL-3.0-or-later
-- The dashboard's numbers (20261219120000_dashboard_stats.sql). Run with supabase/tests/run.sh.
\set ON_ERROR_STOP 1
create function pg_temp.check(ok boolean, what text) returns void language plpgsql as $$
begin if ok is not true then raise exception 'FAILED: %', what; end if; raise notice 'ok: %', what; end $$;
grant execute on all functions in schema pg_temp to anon, authenticated, service_role;

insert into auth.users (id, email, created_at, last_sign_in_at, email_confirmed_at, raw_app_meta_data, raw_user_meta_data) values
 ('00000000-0000-0000-0000-00000000000a', 'a@x', now() - interval '20 days', now() - interval '2 days', now(), '{"provider":"google"}', '{"signup_source":{"utm_source":"youtube"}}'),
 ('00000000-0000-0000-0000-00000000000b', 'b@x', now() - interval '3 days', now() - interval '1 hour', now(), '{"provider":"email"}', '{}'),
 ('00000000-0000-0000-0000-00000000000c', 'c@x', now(), null, null, '{}', '{"signup_source":{"ref":"reddit"}}');
insert into public.lessons (user_id, id, title, data, free) values
 ('00000000-0000-0000-0000-00000000000a', 'l1', 'L1', '{}', true),
 ('00000000-0000-0000-0000-00000000000a', 'l2', 'L2', '{}', false),
 ('00000000-0000-0000-0000-00000000000b', 'l3', 'L3', '{}', true);
insert into public.subscriptions (user_id, provider_subscription_id, billing_interval, status, had_trial, last_event_at, trial_ends_at) values
 ('00000000-0000-0000-0000-00000000000a', 'sub_1', 'month', 'active', true, now(), null),
 ('00000000-0000-0000-0000-00000000000b', 'sub_2', 'year', 'trialing', true, now(), now() + interval '3 days');

-- 1. Only the service role may call it.
set role anon;
do $$ begin perform public.dashboard_stats(30); raise exception 'FAILED: anon could call dashboard_stats';
exception when insufficient_privilege then raise notice 'ok: anon refused'; end $$;
reset role;
set role authenticated;
do $$ begin perform public.dashboard_stats(30); raise exception 'FAILED: a signed-in user could call dashboard_stats';
exception when insufficient_privilege then raise notice 'ok: signed-in user refused'; end $$;
reset role;

-- 2. The numbers.
set role service_role;
create temp table s as select public.dashboard_stats(30) as j;
select pg_temp.check((select (j #>> '{users,total}')::int = 3 from s), 'three accounts');
select pg_temp.check((select (j #>> '{users,new_7d}')::int = 2 from s), 'two new this week');
select pg_temp.check((select (j #>> '{users,active_7d}')::int = 2 from s), 'two active this week');
select pg_temp.check((select (j #>> '{users,with_lessons}')::int = 2 from s), 'two lesson makers');
select pg_temp.check((select j #>> '{users,by_source,youtube}' = '1' and j #>> '{users,by_source,reddit}' = '1' and j #>> '{users,by_source,not recorded}' = '1' from s), 'sign-up sources');
select pg_temp.check((select j #>> '{users,by_provider,google}' = '1' and j #>> '{users,by_provider,email}' = '2' from s), 'sign-in methods');
select pg_temp.check((select (j #>> '{content,lessons}')::int = 3 and (j #>> '{content,free_lessons}')::int = 2 from s), 'lessons');
select pg_temp.check((select j #>> '{billing,by_status,active}' = '1' and j #>> '{billing,by_status,trialing}' = '1' from s), 'subscriptions by status');
select pg_temp.check((select (j #>> '{billing,trials_ending_7d}')::int = 1 and (j #>> '{billing,paid_after_trial}')::int = 1 from s), 'trials and conversions');
select pg_temp.check((select jsonb_array_length(j -> 'daily') = 30 from s), 'thirty days');
select pg_temp.check((select (j -> 'daily' -> 29 ->> 'users_total')::int = 3 from s), 'running total ends at all accounts');
select pg_temp.check((select jsonb_array_length(public.dashboard_stats(999) -> 'daily') = 365), 'days capped at 365');
select pg_temp.check((select position('@' in j::text) = 0 from s), 'no email address in the answer');
reset role;
\echo PASSED
