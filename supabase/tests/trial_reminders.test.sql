-- SPDX-License-Identifier: GPL-3.0-or-later
-- Trial reminders (20261215170000_trial_reminders.sql). Run with run.sh.
\set ON_ERROR_STOP 1
create function pg_temp.check(ok boolean, what text) returns void language plpgsql as $$
begin if ok is not true then raise exception 'FAILED: %', what; end if; raise notice 'ok: %', what; end $$;
insert into auth.users (id, email) values
 ('00000000-0000-0000-0000-0000000000a1', 'due@x'),
 ('00000000-0000-0000-0000-0000000000b1', 'cancelled@x'),
 ('00000000-0000-0000-0000-0000000000c1', 'later@x'),
 ('00000000-0000-0000-0000-0000000000d1', 'too-late@x'),
 ('00000000-0000-0000-0000-0000000000e1', 'paying@x');
insert into public.subscriptions (user_id, provider_subscription_id, status, trial_ends_at, cancel_at_period_end, billing_interval, last_event_at) values
 ('00000000-0000-0000-0000-0000000000a1', 'sub_a', 'trialing', now() + interval '40 hours', false, 'month', now()),
 ('00000000-0000-0000-0000-0000000000b1', 'sub_b', 'trialing', now() + interval '40 hours', true, 'year', now()),
 ('00000000-0000-0000-0000-0000000000c1', 'sub_c', 'trialing', now() + interval '5 days', false, 'year', now()),
 ('00000000-0000-0000-0000-0000000000d1', 'sub_d', 'trialing', now() + interval '3 hours', false, 'year', now()),
 ('00000000-0000-0000-0000-0000000000e1', 'sub_e', 'active', now() + interval '40 hours', false, 'year', now());

set role authenticated;
select pg_temp.check(not has_function_privilege('public.trial_reminders_claim(integer)', 'execute'), 'users cannot claim reminders');
reset role;
set role service_role;
create temp table got as select * from public.trial_reminders_claim();
select pg_temp.check((select count(*) = 1 and min(email) = 'due@x' and min(billing_interval) = 'month' from got), 'only the renewing trial ending in two days is due');
select pg_temp.check((select count(*) = 0 from public.trial_reminders_claim()), 'claimed once');
select public.trial_reminder_release('00000000-0000-0000-0000-0000000000a1');
select pg_temp.check((select count(*) = 1 from public.trial_reminders_claim()), 'released: due again');
reset role;
select 'PASSED' as trial_reminders;
