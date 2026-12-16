// SPDX-License-Identifier: GPL-3.0-or-later
// Paddle's webhook (docs/billing.md). Paddle posts every subscription and transaction event
// here; this checks the signature and hands the event to public.billing_apply_event, which
// keeps it once and updates public.subscriptions.
//
// Secrets: PADDLE_WEBHOOK_SECRET (the notification destination's secret key; during a move from
// sandbox to live, both keys separated by a comma). SUPABASE_URL and
// SUPABASE_SERVICE_ROLE_KEY are set by Supabase. Deploy with JWT verification off: Paddle
// signs its requests itself and sends no Supabase token.
import { createClient } from 'npm:@supabase/supabase-js@2'
import { verifyAny } from './signature.ts'

const secrets = (Deno.env.get('PADDLE_WEBHOOK_SECRET') ?? '').split(',')
const db = createClient(
  Deno.env.get('SUPABASE_URL') ?? '',
  Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '',
  { auth: { persistSession: false } },
)

Deno.serve(async (req) => {
  if (req.method !== 'POST') return new Response('Method not allowed', { status: 405 })
  const body = await req.text()
  if (!(await verifyAny(body, req.headers.get('paddle-signature'), secrets))) {
    return new Response('Bad signature', { status: 401 })
  }
  let event: unknown
  try {
    event = JSON.parse(body)
  } catch {
    return new Response('Bad JSON', { status: 400 })
  }
  const { data, error } = await db.rpc('billing_apply_event', { p_event: event })
  if (error) {
    // 5xx: Paddle retries the event later.
    console.error('billing_apply_event failed', error.message)
    return new Response('Could not record the event', { status: 500 })
  }
  console.log('paddle event', (event as { event_type?: string }).event_type, data)
  return new Response(JSON.stringify({ result: data }), {
    headers: { 'Content-Type': 'application/json' },
  })
})
