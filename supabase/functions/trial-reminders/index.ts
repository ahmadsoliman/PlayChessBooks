// SPDX-License-Identifier: GPL-3.0-or-later
// The reminder two days before a free week ends (docs/billing.md). Run every hour by pg_cron
// (docs/billing.md has the schedule). Each run claims the trials that are due
// (public.trial_reminders_claim, each once), emails them, and releases any it couldn't send.
// Calling it more often sends nothing twice. Deploy with JWT verification off; set CRON_SECRET
// to require "Authorization: Bearer <CRON_SECRET>".
//
// Secrets: SMTP_HOST, SMTP_PORT (465), SMTP_USER, SMTP_PASS, MAIL_FROM (e.g.
// "PlayChessBooks <no-reply@playchessbooks.site>"), SITE_URL, optional CRON_SECRET, and optional
// PADDLE_API_KEY + PADDLE_ENV to put the reader's real first charge (their currency and tax)
// in the email. SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are set by Supabase.
import { createClient } from 'npm:@supabase/supabase-js@2'
import nodemailer from 'npm:nodemailer@6'
import { HTML, SUBJECT } from './email.ts'
import { fill, longDate, priceLine } from './fill.ts'

const env = (name: string) => Deno.env.get(name) ?? ''
const db = createClient(env('SUPABASE_URL'), env('SUPABASE_SERVICE_ROLE_KEY'), {
  auth: { persistSession: false },
})
const SITE = (env('SITE_URL') || 'https://playchessbooks.site').replace(/\/$/, '')
const PADDLE_API =
  env('PADDLE_ENV') === 'production' ? 'https://api.paddle.com' : 'https://sandbox-api.paddle.com'

interface Due {
  user_id: string
  email: string | null
  trial_ends_at: string
  billing_interval: string | null
  provider_subscription_id: string
}

/** The first charge after the trial, from Paddle: amount (smallest unit) and currency. */
async function firstCharge(subscriptionId: string) {
  const key = env('PADDLE_API_KEY')
  if (!key) return null
  try {
    const r = await fetch(
      `${PADDLE_API}/subscriptions/${encodeURIComponent(subscriptionId)}?include=next_transaction`,
      { headers: { Authorization: `Bearer ${key}` } },
    )
    if (!r.ok) return null
    const totals = (await r.json())?.data?.next_transaction?.details?.totals
    return typeof totals?.grand_total === 'string' && typeof totals?.currency_code === 'string'
      ? { amount: totals.grand_total, currency: totals.currency_code }
      : null
  } catch {
    return null
  }
}

Deno.serve(async (req) => {
  const secret = env('CRON_SECRET')
  if (secret && req.headers.get('authorization') !== `Bearer ${secret}`) {
    return new Response('Unauthorized', { status: 401 })
  }
  if (!env('SMTP_HOST') || !env('MAIL_FROM')) {
    return new Response('Email is not set up (SMTP_HOST, MAIL_FROM)', { status: 503 })
  }
  const mail = nodemailer.createTransport({
    host: env('SMTP_HOST'),
    port: Number(env('SMTP_PORT') || 465),
    secure: Number(env('SMTP_PORT') || 465) === 465,
    auth: { user: env('SMTP_USER'), pass: env('SMTP_PASS') },
  })

  const { data, error } = await db.rpc('trial_reminders_claim')
  if (error) {
    console.error('trial_reminders_claim failed', error.message)
    return new Response('Could not read the trials', { status: 500 })
  }
  let sent = 0
  let failed = 0
  for (const due of (data ?? []) as Due[]) {
    try {
      if (!due.email) throw new Error('no email address')
      const values = {
        SITE,
        END_DATE: longDate(due.trial_ends_at),
        PRICE: priceLine(due.billing_interval, await firstCharge(due.provider_subscription_id)),
      }
      await mail.sendMail({
        from: env('MAIL_FROM'),
        to: due.email,
        subject: fill(SUBJECT, values),
        html: fill(HTML, values),
        text: fill(
          'Your PlayChessBooks free week ends on {{END_DATE}}. After that your plan continues and ' +
            'Paddle charges {{PRICE}} to the card you entered. Nothing to do if you want to keep ' +
            'going. To cancel before then: {{SITE}}/account',
          values,
        ),
      })
      sent++
    } catch (err) {
      failed++
      console.error('reminder not sent', due.user_id, err instanceof Error ? err.message : err)
      await db.rpc('trial_reminder_release', { p_user_id: due.user_id })
    }
  }
  console.log('trial reminders', { sent, failed })
  return new Response(JSON.stringify({ sent, failed }), {
    headers: { 'Content-Type': 'application/json' },
  })
})
