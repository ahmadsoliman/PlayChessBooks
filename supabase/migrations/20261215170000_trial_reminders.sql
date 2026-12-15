-- SPDX-License-Identifier: GPL-3.0-or-later
-- The reminder email two days before a free week ends (docs/billing.md). Paddle sends no
-- reminder for trials of 7 days or less, and the pricing page promises one.
--
-- The Edge Function `trial-reminders` runs every hour. It claims the trials that are due here
-- (each one once), emails them, and hands back any it couldn't send so the next run tries again.

alter table public.subscriptions add column trial_reminder_sent_at timestamptz;

-- Due: a free week that renews (not cancelled) and ends in 12 to 48 hours. The upper bound sends
-- it two days before; the lower one skips trials so close to the end that the email would only
-- arrive after the charge.
create function public.trial_reminders_claim(p_limit integer default 50)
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
  returning s.user_id,
            (select u.email from auth.users u where u.id = s.user_id)::text,
            s.trial_ends_at,
            s.billing_interval,
            s.provider_subscription_id;
$$;

-- An email that couldn't be sent: due again on the next run.
create function public.trial_reminder_release(p_user_id uuid)
returns void
language sql
volatile
security definer
set search_path = ''
as $$
  update public.subscriptions set trial_reminder_sent_at = null where user_id = p_user_id;
$$;

revoke execute on function public.trial_reminders_claim(integer) from public, anon, authenticated;
revoke execute on function public.trial_reminder_release(uuid) from public, anon, authenticated;
grant execute on function public.trial_reminders_claim(integer) to service_role;
grant execute on function public.trial_reminder_release(uuid) to service_role;
