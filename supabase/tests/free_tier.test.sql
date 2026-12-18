-- SPDX-License-Identifier: GPL-3.0-or-later
-- The free tier (20261218120000_free_tier.sql). Run with supabase/tests/run.sh.
\set ON_ERROR_STOP 1
insert into auth.users (id, email) values
 ('00000000-0000-0000-0000-00000000000a', 'Reader.One@Gmail.com'),
 ('00000000-0000-0000-0000-00000000000b', 'b@x.org'),
 ('00000000-0000-0000-0000-00000000000c', 'c@x.org');
create function pg_temp.as_user(u text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claim.sub', u, false);
  perform set_config('request.jwt.claims', json_build_object('sub', u)::text, false);
  execute 'set role authenticated';
end $$;
create function pg_temp.check(ok boolean, what text) returns void language plpgsql as $$
begin if ok is not true then raise exception 'FAILED: %', what; end if; raise notice 'ok: %', what; end $$;
create function pg_temp.new_lesson(id text) returns text language plpgsql as $$
begin
  insert into public.lessons (id, title, data) values (id, id, '{}'::jsonb);
  return 'saved';
exception when others then
  if sqlerrm like 'FREE_LESSONS_USED:%' then return 'FREE_LESSONS_USED'; end if;
  raise;
end $$;
grant execute on all functions in schema pg_temp to authenticated;

-- One mailbox, however it is written.
select pg_temp.check(private.email_key('Reader.One+chess@GoogleMail.com') = private.email_key('readerone@gmail.com'), 'gmail dots, +tag, case and googlemail are one mailbox');
select pg_temp.check(private.email_key('a.b+x@x.org') = private.email_key('A.B@x.org'), '+tag dropped for every domain');
select pg_temp.check(private.email_key('a.b@x.org') <> private.email_key('ab@x.org'), 'dots count outside Gmail');
select pg_temp.check(private.email_key('nobody') is null and private.email_key('+x@x.org') is null, 'not an address: no key');
select pg_temp.check(private.email_key('a@x.org') not like '%a@x.org%', 'only a hash is kept');

update private.limits set value = 1 where name = 'billing_enabled';

-- 1. A new account: 3 free lessons, everything else open, no coach.
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
select pg_temp.check((select not has_access and free_lessons_left = 3 and free_lesson_ids = '{}' from public.my_access()), 'new account: no access, 3 free lessons');
insert into public.groups (id, name) values ('g1', 'G');
insert into public.books (id, fingerprint, data) values ('b1', 'fp', '{}'::jsonb);
update public.books set data = '{"page": 2}'::jsonb where id = 'b1';
select pg_temp.check(true, 'new account: books and groups can be written');
insert into public.user_settings (key, value) values ('k', '1');
select pg_temp.check(public.take_coach_call() = -2, 'new account: coach refused for no access');
select pg_temp.check(public.take_page_read('gemini') >= 0, 'new account: a page read with a free lesson left');
select pg_temp.check(public.take_page_read('gemini', false) >= 0, 'new account: a cross-check uses no free read');
reset role;
select pg_temp.check((select page_reads = 1 from private.free_used('00000000-0000-0000-0000-00000000000a')), 'one free read used');
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
select pg_temp.check(pg_temp.new_lesson('l1') = 'saved', 'free lesson 1');
select pg_temp.check((select free from public.lessons where id = 'l1'), 'lesson 1 is marked free');
-- An upsert of the same lesson is an update: nothing more is used.
insert into public.lessons (id, title, data) values ('l1', 'again', '{}'::jsonb)
  on conflict (user_id, id) do update set title = excluded.title;
select pg_temp.check((select free_lessons_left = 2 from public.my_access()), 'upsert of an existing lesson uses nothing');
-- Users can't mark a lesson free, or unmark one.
update public.lessons set free = false where id = 'l1';
select pg_temp.check((select free from public.lessons where id = 'l1'), 'free flag kept on update');
select pg_temp.check(pg_temp.new_lesson('l2') = 'saved', 'free lesson 2');
-- A lesson that can't be saved (too big) uses nothing: the statement is rolled back.
do $$ begin
  insert into public.lessons (id, title, data) values ('big', repeat('x', 2000), '{}'::jsonb);
exception when check_violation then raise notice 'ok: refused lesson'; end $$;
select pg_temp.check((select free_lessons_left = 1 from public.my_access()), 'a refused lesson uses nothing');
-- Two at once with one left: the whole statement fails and uses nothing.
do $$ begin
  insert into public.lessons (id, title, data) values ('m1', 'm', '{}'::jsonb), ('m2', 'm', '{}'::jsonb);
  raise exception 'should fail';
exception when others then
  if sqlerrm not like 'FREE_LESSONS_USED:%' then raise; end if;
  raise notice 'ok: a batch over the free lessons is refused';
end $$;
select pg_temp.check(pg_temp.new_lesson('l3') = 'saved', 'free lesson 3');
select pg_temp.check((select free_lessons_left = 0 and free_lesson_ids = '{l1,l2,l3}' from public.my_access()), 'no free lessons left, three free ids');
select pg_temp.check(pg_temp.new_lesson('l4') = 'FREE_LESSONS_USED', 'lesson 4 refused with FREE_LESSONS_USED');
select pg_temp.check(public.take_page_read('gemini') = -2, 'no free lesson left: page read refused as no access (-2)');
select pg_temp.check(not public.take_paid_read('gemini'), 'the older take_paid_read refuses too');
-- Deleting a free lesson doesn't give it back.
delete from public.lessons where id = 'l3';
select pg_temp.check((select free_lessons_left = 0 from public.my_access()), 'deleting a free lesson gives nothing back');
-- Free lessons can still be changed.
update public.lessons set title = 'renamed' where id = 'l1';
select pg_temp.check((select title = 'renamed' from public.lessons where id = 'l1'), 'free lessons can be changed');
reset role;

-- 2. Same mailbox, new account (deleted and signed up again, with an alias): nothing new.
delete from auth.users where id = '00000000-0000-0000-0000-00000000000a';
insert into auth.users (id, email) values ('00000000-0000-0000-0000-0000000000a2', 'readerone+again@googlemail.com');
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a2');
select pg_temp.check((select free_lessons_left = 0 from public.my_access()), 'same mailbox after deleting the account: no free lessons');
select pg_temp.check(pg_temp.new_lesson('x1') = 'FREE_LESSONS_USED', 'same mailbox: lesson refused');
reset role;

-- 3. Changing the email doesn't start over either (counted per account too).
select pg_temp.as_user('00000000-0000-0000-0000-00000000000b');
select pg_temp.check(pg_temp.new_lesson('b1') = 'saved', 'b: free lesson 1');
reset role;
update auth.users set email = 'new-b@x.org' where id = '00000000-0000-0000-0000-00000000000b';
select pg_temp.as_user('00000000-0000-0000-0000-00000000000b');
select pg_temp.check((select free_lessons_left = 2 from public.my_access()), 'b: new email keeps the count');
reset role;

-- 4. Free page reads run out too, even with free lessons left.
update private.limits set value = 2 where name = 'free_page_reads_per_account';
select pg_temp.as_user('00000000-0000-0000-0000-00000000000c');
select pg_temp.check(public.take_page_read('llamaparse') >= 0, 'c: free read 1');
select pg_temp.check(public.take_page_read('llamaparse') >= 0, 'c: free read 2');
select pg_temp.check(public.take_page_read('llamaparse') = -2, 'c: free reads used up');
select pg_temp.check((select free_lessons_left = 3 from public.my_access()), 'c: reads use no free lesson');
set role anon;
do $$ begin perform public.take_page_read('gemini'); raise exception 'should fail';
exception when insufficient_privilege then raise notice 'ok: anon cannot read pages'; end $$;
reset role;
select pg_temp.as_user('');
select pg_temp.check(public.take_page_read('gemini') = -3, 'no user: signed out (-3)');
reset role;
-- An anonymous session is signed out: no free lessons, no reads.
insert into auth.users (id, email) values ('00000000-0000-0000-0000-0000000000d1', null);
select pg_temp.as_user('00000000-0000-0000-0000-0000000000d1');
select set_config('request.jwt.claims', json_build_object('sub', '00000000-0000-0000-0000-0000000000d1', 'is_anonymous', true)::text, false);
select pg_temp.check(pg_temp.new_lesson('anon1') = 'FREE_LESSONS_USED', 'anonymous: no free lessons');
select pg_temp.check(public.take_page_read('gemini') = -3, 'anonymous: no reads');
reset role;

-- 5. With a free week: lessons and reads as before, nothing free is used.
insert into public.subscriptions (user_id, provider_subscription_id, status, trial_ends_at, billing_interval, had_trial, last_event_at)
 values ('00000000-0000-0000-0000-00000000000c', 'sub_c', 'trialing', now() + interval '7 days', 'month', true, now());
select pg_temp.as_user('00000000-0000-0000-0000-00000000000c');
select pg_temp.check(public.take_page_read('llamaparse') >= 0, 'trial: reads after the free reads ran out');
select pg_temp.check(pg_temp.new_lesson('c1') = 'saved', 'trial: lesson saved');
select pg_temp.check((select not free from public.lessons where id = 'c1'), 'trial: lesson not marked free');
select pg_temp.check((select free_lessons_left = 3 from public.my_access()), 'trial: no free lesson used');
select pg_temp.check(public.take_coach_call() >= 0, 'trial: coach works');
reset role;
-- 6. Trial ended: the trial's lessons stay; the free lessons are still there to use.
update public.subscriptions set status = 'canceled' where user_id = '00000000-0000-0000-0000-00000000000c';
update private.limits set value = 15 where name = 'free_page_reads_per_account';
select pg_temp.as_user('00000000-0000-0000-0000-00000000000c');
select pg_temp.check((select not has_access and free_lessons_left = 3 from public.my_access()), 'after the trial: no access, free lessons left');
select pg_temp.check((select count(*) = 1 from public.lessons), 'after the trial: lessons kept');
update public.lessons set title = 'kept' where id = 'c1';
select pg_temp.check(pg_temp.new_lesson('c2') = 'saved', 'after the trial: a free lesson');
select pg_temp.check(public.take_coach_call() = -2, 'after the trial: no coach');
reset role;
-- 7. Billing off (self-hosted): everyone has access, nothing free is used.
update private.limits set value = 0 where name = 'billing_enabled';
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a2');
select pg_temp.check(pg_temp.new_lesson('off') = 'saved', 'billing off: lessons saved');
reset role;
-- Nobody but the database reads the usage table.
set role authenticated;
do $$ begin perform 1 from private.free_usage; raise exception 'should fail';
exception when insufficient_privilege then raise notice 'ok: usage is private'; end $$;
reset role;
select 'ALL TESTS PASSED';
