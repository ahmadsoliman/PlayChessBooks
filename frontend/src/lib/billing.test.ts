// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it } from 'vitest'
import { describeAccess, yearlySaving, type Access } from './billing'

const base: Access = {
  has_access: true,
  status: 'active',
  trial_ends_at: null,
  current_period_end: '2027-01-14T10:00:00Z',
  cancel_at_period_end: false,
  interval: 'month',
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
    expect(describeAccess({ ...base, status: 'none', has_access: false })).toBe('No plan yet.')
  })
})
