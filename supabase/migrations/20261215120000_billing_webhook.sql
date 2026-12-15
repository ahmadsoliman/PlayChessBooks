-- SPDX-License-Identifier: GPL-3.0-or-later
-- Paddle's webhook events into public.subscriptions (docs/billing.md).
--
-- The Edge Function `billing-webhook` checks the Paddle-Signature header and hands the event
-- here, as the service role. Every event is kept once in private.billing_events (a repeat
-- changes nothing); subscription.* events update the account's row, unless a newer event
-- already did.

create function public.billing_apply_event(p_event jsonb)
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
    select s.user_id into uid from public.subscriptions s
      where s.provider_subscription_id = sub_id
         or s.provider_customer_id = d ->> 'customer_id'
      limit 1;
  end if;
  if uid is null or not exists (select 1 from auth.users where id = uid) then
    return 'no_user';
  end if;

  select * into prev from public.subscriptions where user_id = uid;
  had_prev := found;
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

  cycle := item -> 'price' -> 'billing_cycle' ->> 'interval';
  trial_end := coalesce(
    (item -> 'trial_dates' ->> 'ends_at')::timestamptz,
    case when new_status = 'trialing' then (d -> 'current_billing_period' ->> 'ends_at')::timestamptz end
  );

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
    coalesce(d -> 'scheduled_change' ->> 'action', '') = 'cancel',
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

