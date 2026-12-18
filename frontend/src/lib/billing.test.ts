// SPDX-License-Identifier: GPL-3.0-or-later
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  cancelSubscription,
  coachLocked,
  describeAccess,
  freeLessonsText,
  isLapsed,
  isSubscribed,
  lessonsLocked,
  studyLocked,
  toAccess,
  openBillingPortal,
  yearlySaving,
  type Access,
} from './billing'

const base: Access = {
  has_access: true,
  status: 'active',
  trial_ends_at: null,
  current_period_end: '2027-01-14T10:00:00Z',
  cancel_at_period_end: false,
  interval: 'month',
  free_lessons_left: 0,
  free_lesson_ids: [],
}

describe('billing', () => {
  it('works out the yearly saving', () => {
    expect(yearlySaving()).toBe(33)
  })

  it('describes each state of the plan in one line', () => {
    expect(describeAccess(base)).toBe('Monthly plan, renews on 14 January 2027.')
    expect(describeAccess({ ...base, cancel_at_period_end: true })).toBe(
      'Cancelled: access until 14 January 2027.',
    )
    expect(
      describeAccess({ ...base, status: 'trialing', trial_ends_at: '2026-12-21T10:00:00Z' }),
    ).toBe('Free week: ends on 21 December 2026. Then US$4.99 a month.')
    expect(describeAccess({ ...base, status: 'canceled', has_access: false })).toMatch(/ended/)
    expect(
      describeAccess({ ...base, status: 'none', has_access: false, free_lessons_left: 3 }),
    ).toBe('Free account: 3 free lessons left to make.')
    expect(describeAccess({ ...base, status: 'none', has_access: false })).toBe('Free account.')
  })

  it('fills in the free lessons when the database is older than them', () => {
    const old = { ...base, status: 'none' as const, has_access: false }
    delete (old as Partial<Access>).free_lessons_left
    delete (old as Partial<Access>).free_lesson_ids
    expect(toAccess(old)).toMatchObject({ free_lessons_left: 0, free_lesson_ids: [] })
    expect(toAccess({ ...old, free_lessons_left: -2 }).free_lessons_left).toBe(0)
    expect(toAccess(null)).toMatchObject({ has_access: false, status: 'none' })
    expect(freeLessonsText(1)).toBe('1 free lesson')
    expect(freeLessonsText(3)).toBe('3 free lessons')
  })

  it('locks lessons, Study and the coach only without the plan', () => {
    const free = { ...base, has_access: false, status: 'none' as const }
    // The plan (or the free week): nothing locked.
    expect(lessonsLocked(base)).toBe(false)
    expect(studyLocked(base, 'any')).toBe(false)
    expect(coachLocked(base)).toBe(false)
    // A free account with lessons left: lessons yes, Study only on its free lessons, no coach.
    const left = { ...free, free_lessons_left: 2, free_lesson_ids: ['a'] }
    expect(lessonsLocked(left)).toBe(false)
    expect(studyLocked(left, 'a')).toBe(false)
    expect(studyLocked(left, 'b')).toBe(true)
    expect(coachLocked(left)).toBe(true)
    // Free lessons used: no new lessons.
    expect(lessonsLocked({ ...left, free_lessons_left: 0 })).toBe(true)
    // After the plan ends.
    expect(isLapsed({ ...free, status: 'canceled' })).toBe(true)
    expect(isLapsed(free)).toBe(false)
  })

  it('counts a running subscription, not access given by hand, as subscribed', () => {
    for (const status of ['trialing', 'active', 'past_due'] as const)
      expect(isSubscribed({ ...base, status })).toBe(true)
    for (const status of ['none', 'canceled', 'granted'] as const)
      expect(isSubscribed({ ...base, status })).toBe(false)
  })

  describe('the billing API', () => {
    afterEach(() => vi.unstubAllGlobals())
    const answer = (status: number, body: unknown) =>
      vi.fn().mockResolvedValue(new Response(JSON.stringify(body), { status }))

    it('cancels and returns when access ends', async () => {
      const fetch = answer(200, { ends_at: '2026-12-22T10:00:00Z' })
      vi.stubGlobal('fetch', fetch)
      await expect(cancelSubscription()).resolves.toBe('2026-12-22T10:00:00Z')
      expect(fetch.mock.calls[0][0]).toBe('/api/v1/billing/cancel')
      expect(fetch.mock.calls[0][1]).toMatchObject({ method: 'POST' })
    })

    it('shows the server’s message when it can’t', async () => {
      vi.stubGlobal(
        'fetch',
        answer(409, { error: { code: 'ALREADY_CANCELED', message: 'Already cancelled.' } }),
      )
      await expect(cancelSubscription()).rejects.toThrow('Already cancelled.')
      vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('offline')))
      await expect(cancelSubscription()).rejects.toThrow('Something went wrong')
    })

    it('opens the customer portal in a new tab', async () => {
      const tab = { location: { href: '' }, close: vi.fn() }
      vi.stubGlobal('open', vi.fn().mockReturnValue(tab))
      vi.stubGlobal('fetch', answer(200, { url: 'https://portal.example/x' }))
      await openBillingPortal()
      expect(tab.location.href).toBe('https://portal.example/x')

      vi.stubGlobal('fetch', answer(404, { error: { message: 'No subscription.' } }))
      await expect(openBillingPortal()).rejects.toThrow('No subscription.')
      expect(tab.close).toHaveBeenCalled()
    })
  })
})
