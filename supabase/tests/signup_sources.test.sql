-- SPDX-License-Identifier: GPL-3.0-or-later
-- Sign-up sources in the dashboard (20261221120000_signup_sources.sql, 20261223120000_signup_heard.sql). Run with supabase/tests/run.sh.
\set ON_ERROR_STOP 1
create function pg_temp.check(ok boolean, what text) returns void language plpgsql as $$
begin if ok is not true then raise exception 'FAILED: %', what; end if; raise notice 'ok: %', what; end $$;
grant execute on all functions in schema pg_temp to anon, authenticated, service_role;

insert into auth.users (id, email, created_at, raw_app_meta_data, raw_user_meta_data) values
 ('00000000-0000-0000-0000-000000000001', 'a@x', now() - interval '1 day', '{"provider":"email"}', '{"signup_source":{"ref":"producthunt","referrer":"producthunt","landing":"/"}}'),
 ('00000000-0000-0000-0000-000000000002', 'b@x', now() - interval '1 day', '{"provider":"google"}', '{"signup_source":{"referrer":"producthunt","landing":"/sample","heard":"friend"}}'),
 ('00000000-0000-0000-0000-000000000003', 'c@x', now() - interval '2 days', '{"provider":"email"}', '{"signup_source":{"utm_source":"TikTok","utm_campaign":"opera-game","referrer":"tiktok","landing":"/games/opera-game"}}'),
 ('00000000-0000-0000-0000-000000000004', 'd@x', now() - interval '3 days', '{"provider":"email"}', '{"signup_source":{"referrer":"google","landing":"/chess-books/my-system"}}'),
 ('00000000-0000-0000-0000-000000000005', 'e@x', now() - interval '3 days', '{"provider":"email"}', '{"signup_source":{"landing":"/","heard":"friend"}}'),
 ('00000000-0000-0000-0000-000000000006', 'f@x', now() - interval '20 days', '{"provider":"email"}', '{}');

set role authenticated;
do $$ begin perform public.dashboard_stats(30); raise exception 'FAILED: a signed-in user could call dashboard_stats';
exception when insufficient_privilege then raise notice 'ok: signed-in user still refused'; end $$;
reset role;

set role service_role;
create temp table s as select public.dashboard_stats(30) -> 'users' as u;
select pg_temp.check((select u #>> '{by_source,producthunt}' = '2' from s), 'Product Hunt by ref and by referrer count as one source');
select pg_temp.check((select u #>> '{by_source,tiktok}' = '1' from s), 'utm_source comes first, in lower case');
select pg_temp.check((select u #>> '{by_source,google}' = '1' from s), 'referrer when the link had no tags');
select pg_temp.check((select u #>> '{by_source,direct}' = '1' from s), 'no tags and no referrer is direct');
select pg_temp.check((select u #>> '{by_source,not recorded}' = '1' from s), 'accounts from before sources were saved');
select pg_temp.check((select u #>> '{by_source_7d,not recorded}' is null and u #>> '{by_source_7d,producthunt}' = '2' from s), 'last 7 days');
select pg_temp.check((select u #>> '{by_campaign,tiktok · opera-game}' = '1' and (select count(*) from jsonb_object_keys(u -> 'by_campaign')) = 1 from s), 'campaigns');
select pg_temp.check((select u #>> '{by_landing,/}' = '2' and u #>> '{by_landing,/sample}' = '1' from s), 'landing pages');
select pg_temp.check((select u #>> '{by_heard,friend}' = '2' and (select count(*) from jsonb_object_keys(u -> 'by_heard')) = 1 from s), 'answers to "Where did you hear about us?" (20261223120000_signup_heard.sql)');
select pg_temp.check((select position('@' in u::text) = 0 from s), 'no email address in the answer');
reset role;
\echo PASSED
