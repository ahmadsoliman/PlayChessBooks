// SPDX-License-Identifier: GPL-3.0-or-later
// Paddle.js: the checkout where the reader enters a card for the free week. Loaded only when
// someone starts checkout (or lands on /pricing?_ptxn=… from a Paddle payment link), so the
// rest of the app never fetches Paddle's script.
//
// Settings (public, safe in the bundle): VITE_PADDLE_ENV sandbox|production,
// VITE_PADDLE_CLIENT_TOKEN (test_… or live_…), VITE_PADDLE_PRICE_MONTH and
// VITE_PADDLE_PRICE_YEAR (pri_…, with the free week), VITE_PADDLE_PRICE_MONTH_NO_TRIAL and
// VITE_PADDLE_PRICE_YEAR_NO_TRIAL (the same amounts, paid on the day). The webhook (supabase/functions/billing-webhook) turns the
// finished checkout into a row in public.subscriptions; the app then reads it with my_access().
import type { Paddle, PaddleEventData } from '@paddle/paddle-js'

export type PaddleInterval = 'month' | 'year'

const env = import.meta.env
export const PADDLE_TOKEN = (env.VITE_PADDLE_CLIENT_TOKEN as string | undefined) ?? ''
export const PADDLE_PRICES: Record<PaddleInterval, string> = {
  month: (env.VITE_PADDLE_PRICE_MONTH as string | undefined) ?? '',
  year: (env.VITE_PADDLE_PRICE_YEAR as string | undefined) ?? '',
}
/** For readers who have had their free week: the same prices, paid on the day. */
export const PADDLE_PRICES_NO_TRIAL: Record<PaddleInterval, string> = {
  month: (env.VITE_PADDLE_PRICE_MONTH_NO_TRIAL as string | undefined) ?? '',
  year: (env.VITE_PADDLE_PRICE_YEAR_NO_TRIAL as string | undefined) ?? '',
}
const ENVIRONMENT = env.VITE_PADDLE_ENV === 'production' ? 'production' : 'sandbox'

let paddle: Promise<Paddle> | null = null
const handlers = new Set<(e: PaddleEventData) => void>()

/** Paddle.js, set up once. Fails when the build has no client token. */
export function loadPaddle(): Promise<Paddle> {
  if (!PADDLE_TOKEN) return Promise.reject(new Error('Checkout isn’t set up on this site.'))
  paddle ??= import('@paddle/paddle-js')
    .then(({ initializePaddle }) =>
      initializePaddle({
        environment: ENVIRONMENT,
        token: PADDLE_TOKEN,
        eventCallback: (e) => handlers.forEach((fn) => fn(e)),
      }),
    )
    .then((p) => {
      if (!p) throw new Error('Checkout couldn’t load. Please try again.')
      return p
    })
    .catch((err: unknown) => {
      paddle = null
      throw err instanceof Error ? err : new Error('Checkout couldn’t load. Please try again.')
    })
  return paddle
}

/** Listens to Paddle's checkout events; returns the function that stops listening. */
export function onPaddleEvent(fn: (e: PaddleEventData) => void): () => void {
  handlers.add(fn)
  return () => handlers.delete(fn)
}

export interface LocalPrice {
  /** "₹2.49", "€3.99": Paddle's price for the visitor's country, tax included. */
  text: string
  /** The same price in the currency's smallest unit, for comparing month and year. */
  amount: number
}

/** The plan's prices for the visitor's country (Paddle finds it from their IP address),
 * as Paddle will charge them. Null when the build has no Paddle settings. */
export async function previewPrices(): Promise<Record<PaddleInterval, LocalPrice> | null> {
  if (!PADDLE_PRICES.month || !PADDLE_PRICES.year) return null
  const p = await loadPaddle()
  const r = await p.PricePreview({
    items: [
      { priceId: PADDLE_PRICES.month, quantity: 1 },
      { priceId: PADDLE_PRICES.year, quantity: 1 },
    ],
  })
  const one = (interval: PaddleInterval): LocalPrice | null => {
    const line = r.data.details.lineItems.find((l) => l.price.id === PADDLE_PRICES[interval])
    if (!line) return null
    return { text: line.formattedUnitTotals.total, amount: Number(line.unitTotals.total) }
  }
  const month = one('month')
  const year = one('year')
  return month && year ? { month, year } : null
}
