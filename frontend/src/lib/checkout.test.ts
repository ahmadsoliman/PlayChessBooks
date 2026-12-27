// SPDX-License-Identifier: GPL-3.0-or-later
// Which Paddle price the checkout opens with (docs/billing.md, "One free week").
import { beforeEach, describe, expect, it, vi } from 'vitest'

const m = vi.hoisted(() => ({
  open: vi.fn(),
  rpc: vi.fn(),
  noTrial: { month: 'pri_month_paid', year: 'pri_year_paid' },
}))
vi.mock('./auth', () => ({
  authMode: 'supabase',
  accessToken: vi.fn(),
  getAuth: () => ({ status: 'signedIn', account: { id: 'user-1', email: 'a@example.com' } }),
  onAuthChange: vi.fn(),
  supabase: () => ({ rpc: m.rpc }),
}))
vi.mock('./paddle', () => ({
  PADDLE_PRICES: { month: 'pri_month_trial', year: 'pri_year_trial' },
  PADDLE_PRICES_NO_TRIAL: m.noTrial,
  loadPaddle: () => Promise.resolve({ Checkout: { open: m.open } }),
  onPaddleEvent: vi.fn(),
}))
import { startCheckout } from './billing'

const row = (over: object) =>
  m.rpc.mockResolvedValue({ data: [{ has_access: false, status: 'none', ...over }], error: null })
const opened = () => m.open.mock.calls[0][0].items[0].priceId

describe('startCheckout', () => {
  beforeEach(() => {
    m.open.mockReset()
    Object.assign(m.noTrial, { month: 'pri_month_paid', year: 'pri_year_paid' })
  })

  it('opens the free week for a new account', async () => {
    row({ free_week_used: false })
    await startCheckout('month')
    expect(opened()).toBe('pri_month_trial')
    expect(m.open.mock.calls[0][0].customData).toEqual({ user_id: 'user-1' })
  })

  it('opens the plan without one after a cancelled free week, before the page knew', async () => {
    row({ status: 'canceled', free_week_used: true })
    // The page offered the free week: first the new terms, then the checkout.
    await expect(startCheckout('year')).rejects.toThrow('already had your free week')
    expect(m.open).not.toHaveBeenCalled()
    await startCheckout('year')
    expect(opened()).toBe('pri_year_paid')
  })

  it('does so with a database that doesn’t remember free weeks yet', async () => {
    row({ status: 'canceled' })
    await startCheckout('month')
    expect(opened()).toBe('pri_month_paid')
  })

  it('never falls back to the free week when the other price isn’t set', async () => {
    m.noTrial.month = ''
    row({ status: 'canceled', free_week_used: true })
    await expect(startCheckout('month')).rejects.toThrow('Starting again isn’t open just now')
    expect(m.open).not.toHaveBeenCalled()
  })

  it('doesn’t open next to a running plan, or when the account can’t be read', async () => {
    row({ has_access: true, status: 'trialing', cancel_at_period_end: true, free_week_used: true })
    await expect(startCheckout('month')).rejects.toThrow('Keep my plan')
    m.rpc.mockResolvedValue({ data: null, error: { message: 'offline' } })
    await expect(startCheckout('month')).rejects.toThrow('couldn’t check your account')
    expect(m.open).not.toHaveBeenCalled()
  })
})
