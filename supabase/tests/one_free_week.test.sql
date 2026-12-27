-- SPDX-License-Identifier: GPL-3.0-or-later
-- One free week per person (20261227130000_one_free_week.sql). Run with run.sh.
\set ON_ERROR_STOP 1
insert into auth.users (id, email) values
 ('00000000-0000-0000-0000-0000000000a1', 'Reader.One@gmail.com'),
 ('00000000-0000-0000-0000-0000000000b1', 'two@example.com'),
 ('00000000-0000-0000-0000-0000000000c1', 'three@example.com'),
 ('00000000-0000-0000-0000-0000000000d1', 'four@example.com'),
 ('00000000-0000-0000-0000-0000000000e1', 'five@example.com');
update private.limits set value = 1 where name = 'billing_enabled';
create function pg_temp.check(ok boolean, what text) returns void language plpgsql as $$
begin if ok is not true then raise exception 'FAILED: %', what; end if; raise notice 'ok: %', what; end $$;
create function pg_temp.uid(u text) returns uuid language sql as $$
  select ('00000000-0000-0000-0000-0000000000' || u)::uuid $$;
-- A Paddle subscription event for account `u`, `at` hours from now. The free week, when there
-- is one, ends `trial` hours from now.
create sequence pg_temp.ev_no;
create function pg_temp.send(u text, sub text, status text, at_h numeric, trial_h numeric default null,
  scheduled text default null, with_user boolean default true) returns text language sql as $$
  select public.billing_apply_event(jsonb_build_object(
    'event_id', 'evt_' || nextval('pg_temp.ev_no'), 'event_type', 'subscription.updated',
    'occurred_at', now() + make_interval(secs => at_h * 3600),
    'data', jsonb_build_object(
      'id', sub, 'status', status, 'customer_id', 'ctm_' || u,
      'custom_data', case when with_user then jsonb_build_object('user_id', pg_temp.uid(u)) end,
      'current_billing_period', case when status = 'canceled' then null else jsonb_build_object(
        'ends_at', now() + make_interval(secs => coalesce(trial_h, 720) * 3600)) end,
      'scheduled_change', case when scheduled is not null then jsonb_build_object('action', scheduled) end,
      'items', jsonb_build_array(jsonb_build_object(
        'price', jsonb_build_object('id', 'pri_x', 'billing_cycle', jsonb_build_object('interval', 'month')),
        'trial_dates', case when trial_h is not null then jsonb_build_object(
          'ends_at', now() + make_interval(secs => trial_h * 3600)) end))))) $$;
-- plpgsql: a fresh look, also in the statement that just sent an event.
create function pg_temp.access(u text) returns boolean language plpgsql volatile as $$
begin return private.has_access(pg_temp.uid(u)); end $$;
create function pg_temp.holds(q text) returns boolean language plpgsql volatile as $$
declare r boolean; begin execute 'select ' || q into r; return r; end $$;
create function pg_temp.sees(u text, sql text) returns boolean language plpgsql as $$
declare r boolean;
begin
  perform set_config('request.jwt.claim.sub', pg_temp.uid(u)::text, true);
  perform set_config('request.jwt.claims', json_build_object('sub', pg_temp.uid(u))::text, true);
  set local role authenticated;
  execute 'select ' || sql into r;
  reset role;
  return r;
end $$;

-- 1. The first free week works as before, also when cancelled and kept again.
select pg_temp.check(pg_temp.sees('a1', '(select not free_week_used and repeat_trial_ends_at is null from public.my_access())'), 'new account: free week not used');
select pg_temp.check(pg_temp.send('a1', 'sub_a1', 'trialing', -100, 68) = 'applied', 'first free week');
select pg_temp.check(pg_temp.access('a1'), 'first free week gives access');
select pg_temp.check(pg_temp.sees('a1', '(select free_week_used from public.my_access())'), 'free week used once started');
select pg_temp.check(pg_temp.send('a1', 'sub_a1', 'trialing', -99, 68, 'cancel') = 'applied', 'cancelled in the free week');
select pg_temp.check(pg_temp.send('a1', 'sub_a1', 'trialing', -98, 68) = 'applied', 'cancel undone');
select pg_temp.check((select not cancel_at_period_end from public.subscriptions), 'the plan goes on');
select pg_temp.check(pg_temp.send('a1', 'sub_a1', 'trialing', -97, 200) = 'applied', 'free week moved by support: still the same one');
update auth.users set email = 'reader.new@example.com' where id = pg_temp.uid('a1');
select pg_temp.check(pg_temp.send('a1', 'sub_a1', 'trialing', -96, 200) = 'applied' and pg_temp.access('a1'), 'email changed in the free week: still the same one');

-- 2. A second free week next to the first (two checkouts): refused, and the first stays.
select pg_temp.check(pg_temp.send('a1', 'sub_a2', 'trialing', -90, 78) = 'repeat_trial', 'second free week set apart');
select pg_temp.check(pg_temp.access('a1') and (select provider_subscription_id = 'sub_a1' from public.subscriptions), 'the first free week stays');
select pg_temp.check(pg_temp.send('a1', 'sub_a1', 'canceled', -80) = 'applied', 'first one ends');
select pg_temp.check(not pg_temp.access('a1'), 'the second one gives no access');
select pg_temp.check(pg_temp.sees('a1', '(select status = ''canceled'' and free_week_used and repeat_trial_ends_at > now() and repeat_trial_interval = ''month'' from public.my_access())'), 'the app is told that it will charge');
select pg_temp.check(pg_temp.sees('a1', '(select count(*) = 1 from public.repeat_trials)'), 'own row readable (the backend cancels it)');
select pg_temp.check(pg_temp.sees('b1', '(select count(*) = 0 from public.repeat_trials)'), 'others cannot read it');
select pg_temp.check(not has_table_privilege('authenticated', 'public.repeat_trials', 'insert, update, delete'), 'users cannot write it');
select pg_temp.check(pg_temp.send('a1', 'sub_a2', 'trialing', -70, 78, 'cancel', false) = 'repeat_trial', 'found by subscription id');
select pg_temp.check(pg_temp.sees('a1', '(select repeat_trial_ends_at is null from public.my_access())'), 'cancelled: nothing to warn about');
select pg_temp.check(pg_temp.send('a1', 'sub_a2', 'trialing', -85, 78) = 'repeat_trial' and pg_temp.holds('(select cancel_at_period_end from public.repeat_trials)'), 'an older event changes nothing');
select pg_temp.check(pg_temp.send('a1', 'sub_a2', 'canceled', -60) = 'repeat_trial' and pg_temp.holds('(select status = ''canceled'' and provider_subscription_id = ''sub_a1'' from public.subscriptions)'), 'its end leaves the account as it was');

-- 3. Starting again on the price without a free week: a plan at once, with all it has.
select pg_temp.check(pg_temp.send('a1', 'sub_a3', 'active', -50) = 'applied' and pg_temp.access('a1'), 'start again and pay: access');
select pg_temp.check(pg_temp.send('a1', 'sub_a4', 'trialing', -49, 100) = 'repeat_trial' and pg_temp.holds('(select provider_subscription_id = ''sub_a3'' and status = ''active'' from public.subscriptions)'), 'a free week never replaces a paid plan');
select pg_temp.check(pg_temp.send('a1', 'sub_a4', 'past_due', -48) = 'repeat_trial' and pg_temp.access('a1'), 'nor does its failed payment');
select pg_temp.check(pg_temp.send('a1', 'sub_a3', 'past_due', -47) = 'applied' and pg_temp.access('a1'), 'a paid plan keeps its grace days');

-- 4. A second free week that is paid in the end becomes the plan.
select pg_temp.check(pg_temp.send('b1', 'sub_b1', 'trialing', -400, -232) = 'applied' and pg_temp.send('b1', 'sub_b1', 'canceled', -232) = 'applied', 'free week, then cancelled');
select pg_temp.check(pg_temp.send('b1', 'sub_b2', 'trialing', -231, -63) = 'repeat_trial' and not pg_temp.access('b1'), 'again: no access');
select pg_temp.check(pg_temp.send('b1', 'sub_b2', 'active', -62) = 'applied' and pg_temp.access('b1'), 'charged: access');
select pg_temp.check(pg_temp.sees('b1', '(select status = ''active'' and repeat_trial_ends_at is null from public.my_access())'), 'shown as any plan');
select pg_temp.check(pg_temp.send('b1', 'sub_b2', 'past_due', -10) = 'applied' and pg_temp.access('b1'), 'a later failed renewal has its grace days');

-- 5. A second free week whose first payment fails: no grace days either.
select pg_temp.check(pg_temp.send('c1', 'sub_c1', 'trialing', -400, -232) = 'applied' and pg_temp.send('c1', 'sub_c1', 'canceled', -232) = 'applied', 'free week, then cancelled');
select pg_temp.check(pg_temp.send('c1', 'sub_c2', 'trialing', -200, -32) = 'repeat_trial', 'again');
select pg_temp.check(pg_temp.send('c1', 'sub_c2', 'past_due', -31) = 'applied' and not pg_temp.access('c1'), 'first payment failed: no access');
select pg_temp.check(pg_temp.sees('c1', '(select status = ''past_due'' and not has_access from public.my_access())'), 'and the app asks for a card');
select pg_temp.check(pg_temp.send('c1', 'sub_c2', 'active', -20) = 'applied' and pg_temp.access('c1'), 'paid on a retry: access');
-- The first free week keeps the grace days it always had.
select pg_temp.check(pg_temp.send('d1', 'sub_d1', 'trialing', -170, -2) = 'applied' and pg_temp.send('d1', 'sub_d1', 'past_due', -1) = 'applied' and pg_temp.access('d1'), 'first free week, failed payment: grace days as before');

-- 6. Access given by hand is untouched.
insert into private.grants (user_id, note) values (pg_temp.uid('e1'), 'tester');
select pg_temp.check(pg_temp.send('e1', 'sub_e1', 'trialing', -300, -132) = 'applied' and pg_temp.send('e1', 'sub_e2', 'trialing', -100, 68) = 'repeat_trial' and pg_temp.access('e1'), 'a grant still gives access');

-- 7. Deleting the account.
do $$ begin
  perform set_config('request.jwt.claim.sub', pg_temp.uid('e1')::text, true);
  update public.subscriptions set status = 'canceled' where user_id = pg_temp.uid('e1');
  perform public.delete_my_account();
  raise exception 'should fail';
exception when others then if sqlerrm not like 'SUBSCRIPTION_ACTIVE:%' then raise; end if;
  raise notice 'ok: a second free week that will charge must be cancelled first'; end $$;
select pg_temp.check(pg_temp.send('a1', 'sub_a3', 'canceled', -5) = 'applied' and pg_temp.send('a1', 'sub_a4', 'canceled', -5) = 'repeat_trial', 'all ended');
update auth.users set email = 'reader.last@example.com' where id = pg_temp.uid('a1');
select set_config('request.jwt.claim.sub', pg_temp.uid('a1')::text, false);
select public.delete_my_account();
select set_config('request.jwt.claim.sub', '', false);
select pg_temp.check(not exists (select 1 from auth.users where id = pg_temp.uid('a1')) and not exists (select 1 from public.repeat_trials where user_id = pg_temp.uid('a1')), 'account deleted');
insert into auth.users (id, email) values
 (pg_temp.uid('a2'), 'readerone+again@googlemail.com'), (pg_temp.uid('a3'), 'READER.LAST+x@example.com'),
 (pg_temp.uid('a4'), 'someone-else@gmail.com');
select pg_temp.check(pg_temp.sees('a2', '(select free_week_used and status = ''none'' from public.my_access())'), 'same mailbox, new account: free week used');
select pg_temp.check(pg_temp.send('a2', 'sub_n2', 'trialing', -1, 167) = 'repeat_trial' and not pg_temp.access('a2'), 'and refused');
select pg_temp.check(pg_temp.send('a3', 'sub_n3', 'trialing', -1, 167) = 'repeat_trial' and not pg_temp.access('a3'), 'also with the last address it had');
select pg_temp.check(pg_temp.send('a4', 'sub_n4', 'trialing', -1, 167) = 'applied' and pg_temp.access('a4'), 'another person starts as usual');
select pg_temp.check(not exists (select 1 from private.free_weeks where key like '%@%'), 'no address is kept');

-- 8. The reminder before the charge goes out for a second free week too, once.
delete from public.subscriptions; delete from public.repeat_trials where user_id <> pg_temp.uid('a2');
update public.repeat_trials set trial_ends_at = now() + interval '40 hours';
set role service_role;
select pg_temp.check((select count(*) = 1 and min(provider_subscription_id) = 'sub_n2' from public.trial_reminders_claim()), 'reminder due');
select pg_temp.check((select count(*) = 0 from public.trial_reminders_claim()), 'claimed once');
select public.trial_reminder_release('00000000-0000-0000-0000-0000000000a2');
select pg_temp.check((select count(*) = 1 from public.trial_reminders_claim()), 'released: due again');
reset role;
select 'ALL TESTS PASSED';
