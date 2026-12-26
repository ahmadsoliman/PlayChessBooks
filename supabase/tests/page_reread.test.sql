-- SPDX-License-Identifier: GPL-3.0-or-later
-- Reading a lesson's page again (20261226120000_page_reread.sql). Run with supabase/tests/run.sh.
\set ON_ERROR_STOP 1
insert into auth.users (id, email) values
 ('00000000-0000-0000-0000-00000000000a', 'a@x.org'),
 ('00000000-0000-0000-0000-00000000000b', 'b@x.org');
create function pg_temp.as_user(u text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claim.sub', u, false);
  perform set_config('request.jwt.claims', json_build_object('sub', u)::text, false);
  execute 'set role authenticated';
end $$;
create function pg_temp.check(ok boolean, what text) returns void language plpgsql as $$
begin if ok is not true then raise exception 'FAILED: %', what; end if; raise notice 'ok: %', what; end $$;
grant execute on all functions in schema pg_temp to authenticated;
\set run1 '\'11111111-1111-1111-1111-111111111111\''
\set run2 '\'22222222-2222-2222-2222-222222222222\''

-- With access (billing off): once per lesson, all pages of that one reading.
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
insert into public.lessons (id, title, data) values ('l1', 'L', '{}'::jsonb), ('l2', 'L', '{}'::jsonb), ('l3', 'L', '{}'::jsonb);
select pg_temp.check(public.take_page_reread('gemini', 'nope', :run1) = -5, 'a lesson that is not in the account');
select pg_temp.check(public.take_page_reread('gemini', 'l1', :run1) >= 0, 'the first re-read');
select pg_temp.check(public.take_page_reread('gemini', 'l1', :run1) >= 0, 'its second photo');
select pg_temp.check(public.take_page_reread('llamaparse', 'l1', :run1, false) >= 0, 'its second reader');
select pg_temp.check(public.take_page_reread('gemini', 'l1', :run2) = -4, 'a second re-read is refused');
select pg_temp.check(public.take_page_reread('gemini', 'l2', :run2) >= 0, 'another lesson has its own');
delete from public.lessons where id = 'l1';
insert into public.lessons (id, title, data) values ('l1', 'L', '{}'::jsonb);
select pg_temp.check(public.take_page_reread('gemini', 'l1', :run2) = -4, 'saving it again gives no new one');
reset role;
select pg_temp.check((select count = 3 from private.paid_reads_by_user_month), 're-reads count as pages this month');
update private.limits set value = 0 where name = 'paid_reads_per_user_per_day';
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
select pg_temp.check(public.take_page_reread('gemini', 'l3', :run1) = -1, 'the daily limit holds');
reset role;
select pg_temp.check(not exists (select 1 from private.page_rereads where lesson_id = 'l3'), 'a refused read keeps the re-read');
update private.limits set value = 40 where name = 'paid_reads_per_user_per_day';

-- Users can't see or clear the record.
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
do $$ begin
  delete from private.page_rereads;
  raise exception 'FAILED: users can clear re-reads';
exception when insufficient_privilege then raise notice 'ok: users can''t clear re-reads'; end $$;
reset role;

-- Without a plan: also after the last free lesson, within the free page reads.
update private.limits set value = 1 where name = 'billing_enabled';
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
select pg_temp.check(public.take_page_reread('gemini', 'l3', :run1) = -2, 'no plan: a lesson made with one can''t be read again');
select pg_temp.as_user('00000000-0000-0000-0000-00000000000b');
insert into public.lessons (id, title, data) values ('f1', 'L', '{}'::jsonb);
insert into public.lessons (id, title, data) values ('f2', 'L', '{}'::jsonb);
insert into public.lessons (id, title, data) values ('f3', 'L', '{}'::jsonb);
select pg_temp.check(public.take_page_read('gemini') = -2, 'free lessons used: no new page');
select pg_temp.check(public.take_page_reread('gemini', 'l2', :run1) = -5, 'someone else''s lesson');
select pg_temp.check(public.take_page_reread('gemini', 'f3', :run1) >= 0, 'the last free lesson can be read again');
select pg_temp.check(public.take_page_reread('gemini', 'f3', :run2) = -4, 'once');
reset role;
update private.limits set value = 1 where name = 'free_page_reads_per_account';
select pg_temp.as_user('00000000-0000-0000-0000-00000000000b');
select pg_temp.check(public.take_page_reread('gemini', 'f2', :run2) = -2, 'free page reads used');
reset role;
select pg_temp.check(not exists (select 1 from private.page_rereads where lesson_id = 'f2'), 'nothing read: the re-read is kept');
select pg_temp.check((select lessons = 3 and page_reads = 1 from private.free_used('00000000-0000-0000-0000-00000000000b')), 'a re-read uses no free lesson');

-- Signed out.
select set_config('request.jwt.claim.sub', '', false), set_config('request.jwt.claims', '{}', false);
select pg_temp.check(public.take_page_reread('gemini', 'f1', :run1) = -3, 'signed out');
select pg_temp.check(not has_function_privilege('anon', 'public.take_page_reread(text,text,uuid,boolean)', 'execute'), 'anon can''t call it');
