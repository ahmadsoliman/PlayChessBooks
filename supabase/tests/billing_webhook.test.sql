-- SPDX-License-Identifier: GPL-3.0-or-later
-- Paddle events into subscriptions (20261215120000_billing_webhook.sql). Run with run.sh.
\set ON_ERROR_STOP 1
insert into auth.users (id, email) values
 ('00000000-0000-0000-0000-0000000000a1', 'a@x'), ('00000000-0000-0000-0000-0000000000b1', 'b@x');
update private.limits set value = 1 where name = 'billing_enabled';
create function pg_temp.check(ok boolean, what text) returns void language plpgsql as $$
begin if ok is not true then raise exception 'FAILED: %', what; end if; raise notice 'ok: %', what; end $$;
-- A Paddle subscription event, as the webhook sends it (only the fields we read).
create function pg_temp.ev(id text, typ text, at text, sub text, status text, uid text,
  trial_end text default null, scheduled text default null) returns jsonb language sql as $$
  select jsonb_build_object(
    'event_id', id, 'event_type', typ, 'occurred_at', at,
    'data', jsonb_build_object(
      'id', sub, 'status', status, 'customer_id', 'ctm_1',
      'custom_data', case when uid is null then null else jsonb_build_object('user_id', uid) end,
      'current_billing_period', jsonb_build_object('starts_at', '2026-12-15T00:00:00Z', 'ends_at', '2026-12-22T00:00:00Z'),
      'scheduled_change', case when scheduled is null then null else jsonb_build_object('action', scheduled, 'effective_at', '2026-12-22T00:00:00Z') end,
      'items', jsonb_build_array(jsonb_build_object(
        'price', jsonb_build_object('id', 'pri_month', 'billing_cycle', jsonb_build_object('interval', 'month', 'frequency', 1)),
        'trial_dates', case when trial_end is null then null else jsonb_build_object('starts_at', '2026-12-15T00:00:00Z', 'ends_at', trial_end) end)))) $$;

set role service_role;
select pg_temp.check(public.billing_apply_event(pg_temp.ev('evt_1', 'subscription.created', '2026-12-15T10:00:00Z', 'sub_1', 'trialing', '00000000-0000-0000-0000-0000000000a1', '2026-12-22T00:00:00Z')) = 'applied', 'trial created');
select pg_temp.check(public.billing_apply_event(pg_temp.ev('evt_1', 'subscription.created', '2026-12-15T10:00:00Z', 'sub_1', 'trialing', '00000000-0000-0000-0000-0000000000a1')) = 'duplicate', 'repeat ignored');
reset role;
select pg_temp.check((select status = 'trialing' and had_trial and billing_interval = 'month' and trial_ends_at = '2026-12-22T00:00:00Z' and price_id = 'pri_month' and provider_customer_id = 'ctm_1' from public.subscriptions), 'row as Paddle said');
select pg_temp.check(private.has_access('00000000-0000-0000-0000-0000000000a1'), 'trial gives access');
set role service_role;
-- Later event without custom_data: found by subscription id. Cancel scheduled.
select pg_temp.check(public.billing_apply_event(pg_temp.ev('evt_2', 'subscription.updated', '2026-12-16T10:00:00Z', 'sub_1', 'trialing', null, '2026-12-22T00:00:00Z', 'cancel')) = 'applied', 'update found by subscription id');
-- An older event arriving late changes nothing.
select pg_temp.check(public.billing_apply_event(pg_temp.ev('evt_0', 'subscription.updated', '2026-12-15T11:00:00Z', 'sub_1', 'active', null)) = 'stale', 'older event ignored');
reset role;
select pg_temp.check((select status = 'trialing' and cancel_at_period_end from public.subscriptions), 'cancel at period end recorded');
set role service_role;
select pg_temp.check(public.billing_apply_event(pg_temp.ev('evt_3', 'subscription.past_due', '2026-12-22T01:00:00Z', 'sub_1', 'past_due', null)) = 'applied', 'past due');
select pg_temp.check(public.billing_apply_event(pg_temp.ev('evt_4', 'subscription.updated', '2026-12-23T01:00:00Z', 'sub_1', 'past_due', null)) = 'applied', 'still past due');
reset role;
select pg_temp.check((select past_due_since = '2026-12-22T01:00:00Z' from public.subscriptions), 'grace counts from the first failure');
set role service_role;
select pg_temp.check(public.billing_apply_event(pg_temp.ev('evt_5', 'subscription.canceled', '2026-12-29T01:00:00Z', 'sub_1', 'canceled', null)) = 'applied', 'canceled');
-- New subscription, then a late cancel of the old one: the new one stays.
select pg_temp.check(public.billing_apply_event(pg_temp.ev('evt_6', 'subscription.created', '2027-01-05T01:00:00Z', 'sub_2', 'active', '00000000-0000-0000-0000-0000000000a1')) = 'applied', 'new subscription');
select pg_temp.check(public.billing_apply_event(pg_temp.ev('evt_7', 'subscription.canceled', '2027-01-06T01:00:00Z', 'sub_1', 'canceled', null)) = 'other_subscription', 'old subscription end ignored');
-- Other events are only logged; unknown users are not guessed.
select pg_temp.check(public.billing_apply_event(jsonb_build_object('event_id', 'evt_8', 'event_type', 'transaction.completed', 'occurred_at', '2027-01-05T01:00:00Z', 'data', '{}'::jsonb)) = 'logged', 'transaction logged');
select pg_temp.check(public.billing_apply_event(pg_temp.ev('evt_9', 'subscription.created', '2027-01-05T01:00:00Z', 'sub_9', 'active', '00000000-0000-0000-0000-000000000099')) = 'no_user', 'unknown user');
select pg_temp.check(public.billing_apply_event(jsonb_set(pg_temp.ev('evt_10', 'subscription.created', '2027-01-05T01:00:00Z', 'sub_10', 'active', null), '{data,customer_id}', '"ctm_other"')) = 'no_user', 'no user id and unknown customer');
reset role;
select pg_temp.check((select status = 'active' and provider_subscription_id = 'sub_2' and had_trial and past_due_since is null from public.subscriptions), 'new subscription kept, had_trial stays');
select pg_temp.check((select count(*) = 11 from private.billing_events), 'every event stored once');
set role authenticated;
do $$ begin perform public.billing_apply_event('{}'::jsonb); raise exception 'should fail';
exception when insufficient_privilege then raise notice 'ok: users cannot send events'; end $$;
reset role;
select 'ALL TESTS PASSED';
