-- SPDX-License-Identifier: GPL-3.0-or-later
-- One free week per person (docs/billing.md, "One free week").
--
-- The app sends anyone who has had a free week to prices without one. This is the check behind
-- it: a second free week that reaches the webhook gives no access until its first payment.
--
--   * private.free_weeks remembers whose free week was used, by account and by a hash of the
--     mailbox (private.free_keys, as for the free lessons), and which subscription it was. It
--     stays when the account is deleted.
--   * public.repeat_trials holds every later free week. It never touches the account's row in
--     public.subscriptions, so it can't take away a plan that runs. Once Paddle has charged for
--     it (status active) it becomes the account's subscription like any other.
--   * public.my_access() gains free_week_used, repeat_trial_ends_at and repeat_trial_interval
--     at the end.
--
-- A free week is known by its subscription id: moving its dates in Paddle, or changing the
-- account's email, doesn't make it a second one. Free weeks that started before this migration
-- count as the account's own and go on as they are.
--
-- Apply before or after the app and backend that use it: both work without it.

create table private.free_weeks (
  key text primary key,
  provider_subscription_id text not null,
  created_at timestamptz not null default now()
);
revoke all on private.free_weeks from public, anon, authenticated;

create table public.repeat_trials (
  provider_subscription_id text primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  status text not null check (status in ('trialing', 'active', 'past_due', 'paused', 'canceled')),
  billing_interval text check (billing_interval in ('month', 'year')),
  -- When Paddle takes the first payment, unless it is cancelled before.
  trial_ends_at timestamptz,
  cancel_at_period_end boolean not null default false,
  -- The first payment went through: from then on a subscription like any other.
  activated_at timestamptz,
  trial_reminder_sent_at timestamptz,
  last_event_at timestamptz not null,
  created_at timestamptz not null default now()
);
create index repeat_trials_user on public.repeat_trials (user_id);
alter table public.repeat_trials enable row level security;
revoke all on public.repeat_trials from anon, public, authenticated;
grant select on public.repeat_trials to authenticated;
create policy "own rows: select" on public.repeat_trials for select to authenticated
  using ((select auth.uid()) = user_id);
-- No insert, update or delete for app users: only the webhook (service role) writes.

-- Free weeks so far. An account's current subscription is its own free week, also when an
-- earlier one was forgotten: nobody loses access by this migration.
insert into private.free_weeks (key, provider_subscription_id, created_at)
  select k, s.provider_subscription_id, s.created_at
  from public.subscriptions s
  cross join lateral unnest(private.free_keys(s.user_id)) k
  where s.had_trial or s.status = 'trialing'
  order by s.created_at
on conflict (key) do nothing;

-- Is this subscription the person's one free week? True for the first (and remembers it) and
-- for later events of the same subscription; false for another one.
create function private.take_free_week(p_uid uuid, p_sub text)
returns boolean
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  keys text[] := private.free_keys(p_uid);
  k text;
  first_sub text;
begin
  -- Two checkouts finishing at once: one after the other, in the same order everywhere.
  for k in select unnest(keys) order by 1 loop
    perform pg_advisory_xact_lock(hashtextextended('free_week:' || k, 0));
  end loop;
  select f.provider_subscription_id into first_sub
    from private.free_weeks f
    where f.key = any(keys)
    order by f.provider_subscription_id = p_sub desc, f.created_at
    limit 1;
  first_sub := coalesce(first_sub, p_sub);
  insert into private.free_weeks (key, provider_subscription_id)
    select unnest(keys), first_sub
    on conflict (key) do nothing;
  return first_sub = p_sub;
end;
$$;
revoke execute on function private.take_free_week(uuid, text) from public, anon, authenticated;

-- Shown to the app, so that checkout uses the price without a free week. An account that has
-- had any subscription counts too: the free week is for new customers.
create function private.free_week_used(p_uid uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from private.free_weeks f where f.key = any(private.free_keys(p_uid)))
      or exists (select 1 from public.subscriptions s where s.user_id = p_uid)
$$;
revoke execute on function private.free_week_used(uuid) from public, anon, authenticated;

-- As in 20261214170000_billing_access.sql, but the grace days after a failed payment need an
-- earlier payment when the subscription is a second free week.
create or replace function private.has_access(p_uid uuid)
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
                > now() - make_interval(days => private.limit_of('past_due_grace_days')::integer)
            and not exists (
              select 1 from public.repeat_trials r
              where r.provider_subscription_id = s.provider_subscription_id
                and r.activated_at is null))
      )
    )
  )
$$;
revoke execute on function private.has_access(uuid) from public, anon, authenticated;

-- As in 20261215120000_billing_webhook.sql, with the second free weeks set apart.
create or replace function public.billing_apply_event(p_event jsonb)
returns text
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  ev_id text := p_event ->> 'event_id';
  ev_type text := p_event ->> 'event_type';
  at timestamptz := (p_event ->> 'occurred_at')::timestamptz;
  d jsonb := p_event -> 'data';
  item jsonb := p_event -> 'data' -> 'items' -> 0;
  sub_id text := p_event -> 'data' ->> 'id';
  new_status text := p_event -> 'data' ->> 'status';
  uid uuid;
  prev public.subscriptions%rowtype;
  had_prev boolean;
  cycle text;
  trial_end timestamptz;
  ends_by_cancel boolean;
  is_repeat boolean;
begin
  if ev_id is null or ev_type is null or at is null then
    raise exception 'BAD_EVENT: event_id, event_type and occurred_at are needed.' using errcode = '22023';
  end if;

  insert into private.billing_events (event_id, event_type, occurred_at, payload)
    values (ev_id, ev_type, at, p_event)
    on conflict (event_id) do nothing;
  if not found then
    return 'duplicate';
  end if;
  if ev_type not like 'subscription.%' or sub_id is null then
    return 'logged';
  end if;
  if new_status not in ('trialing', 'active', 'past_due', 'paused', 'canceled') then
    return 'unknown_status';
  end if;

  -- Whose: the user id the checkout put in custom_data, else the account that already has
  -- this subscription or this Paddle customer.
  if (d -> 'custom_data' ->> 'user_id') ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    uid := (d -> 'custom_data' ->> 'user_id')::uuid;
  end if;
  if uid is null then
    select r.user_id into uid from public.repeat_trials r where r.provider_subscription_id = sub_id;
  end if;
  if uid is null then
    select s.user_id into uid from public.subscriptions s
      where s.provider_subscription_id = sub_id
         or s.provider_customer_id = d ->> 'customer_id'
      limit 1;
  end if;
  if uid is null or not exists (select 1 from auth.users where id = uid) then
    return 'no_user';
  end if;

  cycle := item -> 'price' -> 'billing_cycle' ->> 'interval';
  trial_end := coalesce(
    (item -> 'trial_dates' ->> 'ends_at')::timestamptz,
    case when new_status = 'trialing' then (d -> 'current_billing_period' ->> 'ends_at')::timestamptz end
  );
  ends_by_cancel := coalesce(d -> 'scheduled_change' ->> 'action', '') = 'cancel';

  select exists (select 1 from public.repeat_trials r where r.provider_subscription_id = sub_id)
    into is_repeat;
  if not is_repeat and (new_status = 'trialing' or trial_end is not null) then
    is_repeat := not private.take_free_week(uid, sub_id);
  end if;

  select * into prev from public.subscriptions where user_id = uid;
  had_prev := found;

  if is_repeat then
    insert into public.repeat_trials as r (
      provider_subscription_id, user_id, status, billing_interval, trial_ends_at,
      cancel_at_period_end, last_event_at
    ) values (
      sub_id, uid, new_status, case when cycle in ('month', 'year') then cycle end, trial_end,
      ends_by_cancel, at
    )
    on conflict (provider_subscription_id) do update set
      status = excluded.status,
      billing_interval = coalesce(excluded.billing_interval, r.billing_interval),
      trial_ends_at = coalesce(excluded.trial_ends_at, r.trial_ends_at),
      cancel_at_period_end = excluded.cancel_at_period_end,
      last_event_at = excluded.last_event_at
      where r.last_event_at <= excluded.last_event_at;
    -- Active: Paddle has taken the first payment. Remembered also when the event comes late.
    if new_status = 'active' then
      update public.repeat_trials set activated_at = coalesce(activated_at, at)
        where provider_subscription_id = sub_id;
    end if;
    -- Until that payment it isn't the account's subscription. A first payment that fails is
    -- shown on the account (update your card), unless another subscription is running there.
    if new_status <> 'active'
       and not (had_prev and prev.provider_subscription_id = sub_id)
       and not (new_status = 'past_due' and (not had_prev or prev.status = 'canceled')) then
      return 'repeat_trial';
    end if;
  end if;

  if had_prev then
    -- Events can arrive out of order: the newest one wins.
    if prev.last_event_at > at then
      return 'stale';
    end if;
    -- The end of an old subscription never replaces a newer one that still runs.
    if prev.provider_subscription_id <> sub_id and new_status = 'canceled'
       and prev.status <> 'canceled' then
      return 'other_subscription';
    end if;
  end if;

  insert into public.subscriptions as s (
    user_id, provider, provider_subscription_id, provider_customer_id, price_id,
    billing_interval, status, trial_ends_at, current_period_end, cancel_at_period_end,
    past_due_since, had_trial, last_event_at
  ) values (
    uid, 'paddle', sub_id, d ->> 'customer_id', item -> 'price' ->> 'id',
    case when cycle in ('month', 'year') then cycle end,
    new_status,
    trial_end,
    (d -> 'current_billing_period' ->> 'ends_at')::timestamptz,
    ends_by_cancel,
    case when new_status = 'past_due' then
      case when had_prev and prev.status = 'past_due' and prev.provider_subscription_id = sub_id
           then prev.past_due_since else at end
    end,
    new_status = 'trialing' or trial_end is not null,
    at
  )
  on conflict (user_id) do update set
    provider_subscription_id = excluded.provider_subscription_id,
    provider_customer_id = excluded.provider_customer_id,
    price_id = excluded.price_id,
    billing_interval = excluded.billing_interval,
    status = excluded.status,
    trial_ends_at = excluded.trial_ends_at,
    current_period_end = excluded.current_period_end,
    cancel_at_period_end = excluded.cancel_at_period_end,
    past_due_since = excluded.past_due_since,
    had_trial = s.had_trial or excluded.had_trial,
    last_event_at = excluded.last_event_at;
  return 'applied';
end;
$$;
revoke execute on function public.billing_apply_event(jsonb) from public, anon, authenticated;
grant execute on function public.billing_apply_event(jsonb) to service_role;

-- my_access() with the free week at the end (its first columns as before). repeat_trial_* is a
-- second free week that will still charge: the app says so and offers to cancel it.
drop function public.my_access();
create function public.my_access()
returns table (
  has_access boolean,
  status text,
  trial_ends_at timestamptz,
  current_period_end timestamptz,
  cancel_at_period_end boolean,
  "interval" text,
  free_lessons_left integer,
  free_lesson_ids text[],
  free_week_used boolean,
  repeat_trial_ends_at timestamptz,
  repeat_trial_interval text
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
    s.billing_interval,
    private.free_lessons_left(u.uid),
    coalesce(
      (select array_agg(l.id order by l.created_at) from public.lessons l
        where l.user_id = u.uid and l.free),
      '{}'::text[]
    ),
    private.free_week_used(u.uid),
    r.trial_ends_at,
    r.billing_interval
  from (select auth.uid() as uid) u
  left join public.subscriptions s on s.user_id = u.uid
  left join lateral (
    select coalesce(t.trial_ends_at, t.created_at) as trial_ends_at, t.billing_interval
    from public.repeat_trials t
    where t.user_id = u.uid
      and t.status in ('trialing', 'past_due', 'paused')
      and not t.cancel_at_period_end
      and t.provider_subscription_id is distinct from s.provider_subscription_id
    order by 1
    limit 1
  ) r on true
  where u.uid is not null
$$;
revoke execute on function public.my_access() from public, anon;
grant execute on function public.my_access() to authenticated;

-- As in 20261214170000_billing_access.sql, and: a second free week that will still charge must
-- be cancelled first too, and the used free week is remembered for the address the account has
-- now (it may have changed since).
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
  ) or exists (
    select 1 from public.repeat_trials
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
  insert into private.free_weeks (key, provider_subscription_id)
    select k, f.provider_subscription_id
    from unnest(private.free_keys(uid)) k
    join private.free_weeks f on f.key = 'user:' || uid::text
    on conflict (key) do nothing;
  delete from auth.users where id = uid;
end;
$$;
revoke execute on function public.delete_my_account() from public, anon;
grant execute on function public.delete_my_account() to authenticated;

-- The reminder two days before a charge (20261215170000_trial_reminders.sql) goes out for a
-- second free week too.
create or replace function public.trial_reminders_claim(p_limit integer default 50)
returns table (
  user_id uuid,
  email text,
  trial_ends_at timestamptz,
  billing_interval text,
  provider_subscription_id text
)
language sql
volatile
security definer
set search_path = ''
as $$
  with own as (
    update public.subscriptions s
       set trial_reminder_sent_at = now()
     where s.user_id in (
         select d.user_id from public.subscriptions d
          where d.status = 'trialing'
            and not d.cancel_at_period_end
            and d.trial_reminder_sent_at is null
            and d.trial_ends_at > now() + interval '12 hours'
            and d.trial_ends_at <= now() + interval '48 hours'
          order by d.trial_ends_at
          limit p_limit
          for update skip locked)
    returning s.user_id, s.trial_ends_at, s.billing_interval, s.provider_subscription_id
  ), repeated as (
    update public.repeat_trials r
       set trial_reminder_sent_at = now()
     where r.provider_subscription_id in (
         select d.provider_subscription_id from public.repeat_trials d
          where d.status = 'trialing'
            and not d.cancel_at_period_end
            and d.trial_reminder_sent_at is null
            and d.trial_ends_at > now() + interval '12 hours'
            and d.trial_ends_at <= now() + interval '48 hours'
          order by d.trial_ends_at
          limit p_limit
          for update skip locked)
    returning r.user_id, r.trial_ends_at, r.billing_interval, r.provider_subscription_id
  )
  select c.user_id, (select u.email from auth.users u where u.id = c.user_id)::text,
         c.trial_ends_at, c.billing_interval, c.provider_subscription_id
  from (select * from own union all select * from repeated) c;
$$;

-- Only what was claimed just now: a reminder sent on an earlier day isn't sent again.
create or replace function public.trial_reminder_release(p_user_id uuid)
returns void
language sql
volatile
security definer
set search_path = ''
as $$
  update public.subscriptions set trial_reminder_sent_at = null
    where user_id = p_user_id and trial_reminder_sent_at > now() - interval '1 hour';
  update public.repeat_trials set trial_reminder_sent_at = null
    where user_id = p_user_id and trial_reminder_sent_at > now() - interval '1 hour';
$$;

revoke execute on function public.trial_reminders_claim(integer) from public, anon, authenticated;
revoke execute on function public.trial_reminder_release(uuid) from public, anon, authenticated;
grant execute on function public.trial_reminders_claim(integer) to service_role;
grant execute on function public.trial_reminder_release(uuid) to service_role;
