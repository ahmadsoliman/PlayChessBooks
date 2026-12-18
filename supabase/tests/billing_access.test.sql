-- SPDX-License-Identifier: GPL-3.0-or-later
-- Paid access (20261214170000_billing_access.sql). Run with supabase/tests/run.sh.
\set ON_ERROR_STOP 1
insert into auth.users (id, email) values
 ('00000000-0000-0000-0000-00000000000a','a@x'), ('00000000-0000-0000-0000-00000000000b','b@x'),
 ('00000000-0000-0000-0000-00000000000c','c@x');
create function pg_temp.as_user(u text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claim.sub', u, false);
  perform set_config('request.jwt.claims', json_build_object('sub', u)::text, false);
  execute 'set role authenticated';
end $$;
create function pg_temp.check(ok boolean, what text) returns void language plpgsql as $$
begin if ok is not true then raise exception 'FAILED: %', what; end if; raise notice 'ok: %', what; end $$;
grant execute on all functions in schema pg_temp to authenticated;

-- 1. billing off
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
select pg_temp.check((select has_access and status = 'none' from public.my_access()), 'off: everyone has access');
select pg_temp.check(public.take_paid_read('llamaparse'), 'off: reads work');
insert into public.groups (id, name) values ('g1', 'G');
reset role;

-- 2. billing on, nothing
update private.limits set value = 1 where name = 'billing_enabled';
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
select pg_temp.check((select not has_access and status = 'none' from public.my_access()), 'on: no subscription, no access');
select pg_temp.check(public.take_page_read('llamaparse') >= 0, 'on: no access reads with a free lesson (free_tier)');
select pg_temp.check(public.take_coach_call() = -2, 'on: coach refused for no access, not the limit');
select set_config('request.jwt.claims', json_build_object('sub', auth.uid(), 'is_anonymous', true)::text, false);
select pg_temp.check(public.take_coach_call() = -3, 'on: anonymous caller refused as signed out');
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
insert into public.groups (id, name) values ('g2', 'G');
select pg_temp.check((select count(*) = 2 from public.groups), 'on: groups are free (free_tier)');
delete from public.groups where id = 'g2';
delete from public.groups where id = 'g1';
select pg_temp.check((select count(*) = 0 from public.groups), 'on: delete still allowed');
insert into public.user_settings (key, value) values ('k', '1');
do $$ begin
  insert into public.subscriptions (user_id, provider_subscription_id, status, last_event_at)
    values (auth.uid(), 'sub_x', 'active', now());
  raise exception 'should fail';
exception when insufficient_privilege then raise notice 'ok: users cannot write subscriptions';
end $$;
insert into storage.objects (bucket_id, name) values ('book-files', auth.uid()::text || '/a.pdf');
select pg_temp.check(true, 'on: keeping a PDF is free (free_tier)');
reset role;

-- 3. trialing
insert into public.subscriptions (user_id, provider_subscription_id, status, trial_ends_at, billing_interval, had_trial, last_event_at)
 values ('00000000-0000-0000-0000-00000000000a', 'sub_a', 'trialing', now() + interval '7 days', 'month', true, now());
update private.limits set value = 3 where name = 'paid_reads_per_user_per_month';
update private.limits set value = 100 where name = 'paid_reads_per_user_per_day';
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
select pg_temp.check((select has_access and status = 'trialing' and "interval" = 'month' from public.my_access()), 'trial: access');
insert into public.groups (id, name) values ('g3', 'G');
insert into storage.objects (bucket_id, name) values ('book-files', auth.uid()::text || '/b.pdf');
select pg_temp.check(public.take_paid_read('google_ocr'), 'trial: google_ocr read 1 (month count was 2 from steps 1 and 2)');
select pg_temp.check(public.take_paid_read('gemini', false), 'trial: cross-check does not count a page');
select pg_temp.check(not public.take_paid_read('llamaparse'), 'trial: monthly cap of 3 pages reached');
select pg_temp.check(public.take_paid_read('gemini', p_new_page => false), 'trial: cross-check still allowed at cap');
select pg_temp.check(public.take_coach_call() >= 0, 'trial: coach works');
do $$ begin perform public.delete_my_account(); raise exception 'should fail';
exception when others then if sqlerrm not like 'SUBSCRIPTION_ACTIVE:%' then raise; end if;
  raise notice 'ok: delete refused while subscribed'; end $$;
-- B cannot see A's subscription
select pg_temp.as_user('00000000-0000-0000-0000-00000000000b');
select pg_temp.check((select count(*) = 0 from public.subscriptions), 'rls: others rows hidden');
reset role;
-- The daily limit is the only refusal that answers -1 (the backend's DAILY_LIMIT_REACHED).
update private.limits set value = 1 where name = 'coach_per_user_per_day';
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
select pg_temp.check(public.take_coach_call() = -1, 'trial: coach daily limit answers -1');
reset role;

-- 4-6. states
update public.subscriptions set trial_ends_at = now() - interval '2 days';
select pg_temp.check(not private.has_access('00000000-0000-0000-0000-00000000000a'), 'stale trial: no access');
update public.subscriptions set status = 'past_due', past_due_since = now() - interval '3 days';
select pg_temp.check(private.has_access('00000000-0000-0000-0000-00000000000a'), 'past_due in grace: access');
update public.subscriptions set past_due_since = now() - interval '8 days';
select pg_temp.check(not private.has_access('00000000-0000-0000-0000-00000000000a'), 'past_due after grace: no access');
update public.subscriptions set status = 'paused';
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
select pg_temp.check((select not has_access and status = 'canceled' from public.my_access()), 'paused shows as canceled');
reset role;
update public.subscriptions set status = 'canceled';
select pg_temp.check(not private.has_access('00000000-0000-0000-0000-00000000000a'), 'canceled: no access');

-- 7. grants and launch
update private.limits set value = 0 where name = 'billing_enabled';
select pg_temp.check(private.launch_billing() = 3, 'launch grants 3 existing accounts');
select pg_temp.check(private.limit_of('billing_enabled') = 1, 'launch switches billing on');
insert into auth.users (id, email) values ('00000000-0000-0000-0000-00000000000d','d@x');
select pg_temp.as_user('00000000-0000-0000-0000-00000000000c');
select pg_temp.check((select has_access and status = 'granted' from public.my_access()), 'existing account: granted');
select pg_temp.as_user('00000000-0000-0000-0000-00000000000d');
select pg_temp.check((select not has_access and status = 'none' from public.my_access()), 'new account after launch: no access');
reset role;
-- anon
set role anon;
do $$ begin perform public.my_access(); raise exception 'should fail';
exception when insufficient_privilege then raise notice 'ok: anon cannot call my_access'; end $$;
reset role;
select 'ALL TESTS PASSED';
