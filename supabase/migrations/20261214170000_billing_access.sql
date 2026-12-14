-- SPDX-License-Identifier: GPL-3.0-or-later
-- Paid access (docs/billing.md): one plan, a 7-day trial that needs a card, no free tier.
--
-- Paddle runs the money. Its webhooks (a Supabase Edge Function, with the service role) write
-- public.subscriptions; everything here only reads it. The question asked everywhere is
-- private.has_access(user): a trial, a subscription (or a short grace period after a failed
-- renewal), or a grant given by hand.
--
-- Billing starts switched off: private.limits 'billing_enabled' = 0 means every signed-in
-- account has access, as before. To launch, run once as the database owner:
--   select private.launch_billing();
-- It gives every account that exists at that moment lasting access (the user's decision:
-- existing accounts become paid accounts automatically) and then switches billing on.

insert into private.limits (name, value, note) values
  ('billing_enabled', 0, '1 = access needs a trial, a subscription or a grant; 0 = every account has access'),
  ('past_due_grace_days', 7, 'days of access kept after a renewal fails, while Paddle retries the card'),
  ('paid_reads_per_user_per_month', 300, 'LlamaParse, Gemini and OCR reads together, per account, per UTC month')
on conflict (name) do nothing;

-- One row per account: its latest subscription, as Paddle last reported it.
create table public.subscriptions (
  user_id uuid primary key references auth.users (id) on delete cascade,
  provider text not null default 'paddle' check (provider in ('paddle')),
  provider_subscription_id text not null unique,
  provider_customer_id text,
  price_id text,
  billing_interval text check (billing_interval in ('month', 'year')),
  status text not null check (status in ('trialing', 'active', 'past_due', 'paused', 'canceled')),
  trial_ends_at timestamptz,
  current_period_end timestamptz,
  cancel_at_period_end boolean not null default false,
  past_due_since timestamptz,
  -- Once true, stays true: one free week per account, also after a cancel and a new subscription.
  had_trial boolean not null default false,
  -- The occurred_at of the Paddle event this row reflects; older events that arrive late are ignored.
  last_event_at timestamptz not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create trigger subscriptions_touch before update on public.subscriptions
  for each row execute function public.touch_updated_at();

alter table public.subscriptions enable row level security;
revoke all on public.subscriptions from anon, public, authenticated;
grant select on public.subscriptions to authenticated;
create policy "own row: select" on public.subscriptions for select to authenticated
  using ((select auth.uid()) = user_id);
-- No insert, update or delete for app users: only the webhook (service role) writes.

-- Every Paddle event once, by its id: repeats are ignored, and there is a record to check.
create table private.billing_events (
  event_id text primary key,
  event_type text not null,
  occurred_at timestamptz not null,
  received_at timestamptz not null default now(),
  payload jsonb not null
);
revoke all on private.billing_events from public, anon, authenticated;

-- Access given by hand: existing accounts at launch, testers, creators. until null = no end.
create table private.grants (
  user_id uuid primary key references auth.users (id) on delete cascade,
  until timestamptz,
  note text not null default '',
  created_at timestamptz not null default now()
);
revoke all on private.grants from public, anon, authenticated;

create function private.has_access(p_uid uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select p_uid is not null and (
    private.limit_of('billing_enabled') = 0
    or exists (
      select 1 from private.grants g
      where g.user_id = p_uid and (g.until is null or g.until > now())
    )
    or exists (
      select 1 from public.subscriptions s
      where s.user_id = p_uid and (
        s.status = 'active'
        -- A trial Paddle forgot to end still stops a day after its end date.
        or (s.status = 'trialing' and coalesce(s.trial_ends_at, now()) > now() - interval '1 day')
        or (s.status = 'past_due'
            and coalesce(s.past_due_since, s.updated_at)
                > now() - make_interval(days => private.limit_of('past_due_grace_days')::integer))
      )
    )
  )
$$;
revoke execute on function private.has_access(uuid) from public, anon, authenticated;

-- What the app shows: the account's access and plan, in one row. Agreed with the pricing and
-- account pages (frontend/src/lib/billing.ts); add columns at the end, never change these.
create function public.my_access()
returns table (
  has_access boolean,
  status text,
  trial_ends_at timestamptz,
  current_period_end timestamptz,
  cancel_at_period_end boolean,
  "interval" text
)
language sql
stable
security definer
set search_path = ''
as $$
  select
    private.has_access(u.uid),
    case
      when exists (
        select 1 from private.grants g
        where g.user_id = u.uid and (g.until is null or g.until > now())
      ) then 'granted'
      when s.status is null then 'none'
      when s.status = 'paused' then 'canceled'
      else s.status
    end,
    s.trial_ends_at,
    s.current_period_end,
    coalesce(s.cancel_at_period_end, false),
    s.billing_interval
  from (select auth.uid() as uid) u
  left join public.subscriptions s on s.user_id = u.uid
  where u.uid is not null
$$;
revoke execute on function public.my_access() from public, anon;
grant execute on function public.my_access() to authenticated;

-- Launch: every account that exists now keeps access for good, then billing goes on.
create function private.launch_billing()
returns integer
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  n integer;
begin
  insert into private.grants (user_id, until, note)
    select id, null, 'existing account at billing launch' from auth.users
    on conflict (user_id) do nothing;
  get diagnostics n = row_count;
  update private.limits set value = 1 where name = 'billing_enabled';
  return n;
end;
$$;
revoke execute on function private.launch_billing() from public, anon, authenticated;

-- Page reads: no access, no read; and at most paid_reads_per_user_per_month pages a month, on
-- top of the daily limit. A second reader checking the same page (TEXT_CROSS_CHECK) passes
-- p_new_page => false: it counts against the daily and app-wide limits, not the monthly pages.
-- Otherwise as in 20261213104535_limits_and_account_deletion.sql.
create table private.paid_reads_by_user_month (
  month date not null,
  user_id uuid not null references auth.users (id) on delete cascade,
  count integer not null default 0,
  primary key (month, user_id)
);
revoke all on private.paid_reads_by_user_month from public, anon, authenticated;

drop function public.take_paid_read(text);
create function public.take_paid_read(p_reader text, p_new_page boolean default true)
returns boolean
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  today date := (now() at time zone 'utc')::date;
  this_month date := date_trunc('month', now() at time zone 'utc')::date;
  per_user bigint := private.limit_of('paid_reads_per_user_per_day');
  per_month bigint := private.limit_of('paid_reads_per_user_per_month');
  per_reader bigint := private.limit_of(p_reader || '_per_day');
  used integer;
begin
  if uid is null or coalesce((auth.jwt() ->> 'is_anonymous')::boolean, false) then
    return false;
  end if;
  if p_reader not in ('llamaparse', 'gemini', 'google_ocr') then
    return false;
  end if;
  if not private.has_access(uid) then
    return false;
  end if;

  insert into private.paid_reads_by_user (day, user_id) values (today, uid)
    on conflict do nothing;
  select count into used from private.paid_reads_by_user
    where day = today and user_id = uid for update;
  if used >= per_user then
    return false;
  end if;

  insert into private.paid_reads_by_user_month (month, user_id) values (this_month, uid)
    on conflict do nothing;
  select count into used from private.paid_reads_by_user_month
    where month = this_month and user_id = uid for update;
  if p_new_page and used >= per_month then
    return false;
  end if;

  insert into private.paid_reads_by_reader (day, reader) values (today, p_reader)
    on conflict do nothing;
  select count into used from private.paid_reads_by_reader
    where day = today and reader = p_reader for update;
  if used >= per_reader then
    return false;
  end if;

  update private.paid_reads_by_user set count = count + 1 where day = today and user_id = uid;
  if p_new_page then
    update private.paid_reads_by_user_month set count = count + 1
      where month = this_month and user_id = uid;
  end if;
  update private.paid_reads_by_reader set count = count + 1 where day = today and reader = p_reader;
  return true;
end;
$$;
revoke execute on function public.take_paid_read(text, boolean) from public, anon;
grant execute on function public.take_paid_read(text, boolean) to authenticated;

-- Google OCR's app-wide daily ceiling, next to the other readers'.
insert into private.limits (name, value, note) values
  ('google_ocr_per_day', 3000, 'Google Document AI OCR pages for the whole app, per UTC day')
on conflict (name) do nothing;

-- The coach: no access, no question. Otherwise as in 20261214120000_coach_limits.sql.
create or replace function public.take_coach_call()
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
  if not private.has_access(uid) then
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

-- Library writes need access; reading, exporting and deleting never do, so an account
-- without access keeps everything and can take it away. user_settings (reading positions,
-- app settings) stays writable. The error starts with NO_ACCESS so the app can say why.
create function private.require_access_to_write()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
begin
  -- Service role and maintenance (no user in the request) are not checked.
  if uid is not null and not private.has_access(uid) then
    raise exception 'NO_ACCESS: your free week or subscription has ended.'
      using errcode = 'P0001';
  end if;
  return new;
end;
$$;
revoke execute on function private.require_access_to_write() from public, anon, authenticated;

create trigger lessons_access before insert or update on public.lessons
  for each row execute function private.require_access_to_write();
create trigger books_access before insert or update on public.books
  for each row execute function private.require_access_to_write();
create trigger groups_access before insert or update on public.groups
  for each row execute function private.require_access_to_write();

create function private.can_upload_book_file()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select private.has_access((select auth.uid()))
$$;
revoke execute on function private.can_upload_book_file() from public, anon;
grant execute on function private.can_upload_book_file() to authenticated;

drop policy "book files: owner uploads" on storage.objects;
create policy "book files: owner uploads" on storage.objects for insert to authenticated
  with check (
    bucket_id = 'book-files'
    and (storage.foldername(name))[1] = (select auth.uid())::text
    and private.can_keep_book_file(name)
    and private.can_upload_book_file()
  );

-- Deleting the account while a subscription still bills would leave it charging: cancel first.
create or replace function public.delete_my_account()
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
begin
  if uid is null then
    raise exception 'Not signed in.' using errcode = '28000';
  end if;
  if exists (
    select 1 from public.subscriptions
    where user_id = uid and status in ('trialing', 'active', 'past_due', 'paused')
      and not cancel_at_period_end
  ) then
    raise exception 'SUBSCRIPTION_ACTIVE: cancel your subscription first.' using errcode = 'P0001';
  end if;
  if exists (
    select 1 from storage.objects
    where bucket_id = 'book-files' and (storage.foldername(name))[1] = uid::text
  ) then
    raise exception 'FILES_REMAIN: delete the kept PDFs first.' using errcode = 'P0001';
  end if;
  delete from auth.users where id = uid;
end;
$$;
revoke execute on function public.delete_my_account() from public, anon;
grant execute on function public.delete_my_account() to authenticated;
