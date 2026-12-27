// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it } from 'vitest'
import type { Access } from './billing'
import { closePaywall, locksFor, onNoAccess, openPaywall } from './paywall'

const free: Access = {
  has_access: false,
  status: 'none',
  trial_ends_at: null,
  current_period_end: null,
  cancel_at_period_end: false,
  interval: null,
  free_lessons_left: 1,
  free_lesson_ids: ['mine'],
  free_week_used: false,
  repeat_trial_ends_at: null,
  repeat_trial_interval: null,
}

describe('paywall locks', () => {
  it('locks nothing when the access is not known', () => {
    const l = locksFor(null)
    expect(l.coach || l.lessons || l.study('x')).toBe(false)
    expect(l.ready).toBe(true)
  })

  it('opens Study on free lessons and on lessons outside the library', () => {
    const l = locksFor(free)
    expect(l.coach).toBe(true)
    expect(l.lessons).toBe(false)
    expect(l.freeLeft).toBe(1)
    expect(l.study('mine')).toBe(false)
    expect(l.study('other')).toBe(true)
    for (const id of ['sample', 'unsaved', 'shared', 'game-opera']) expect(l.study(id)).toBe(false)
  })

  it('locks new lessons once the free ones are used', () => {
    expect(locksFor({ ...free, free_lessons_left: 0 }).lessons).toBe(true)
  })

  it('locks nothing with the plan', () => {
    const l = locksFor({ ...free, has_access: true, status: 'trialing' })
    expect(l.coach || l.lessons || l.study('other')).toBe(false)
    expect(l.freeLeft).toBeNull()
  })
})

describe('onNoAccess', () => {
  it('only takes errors that say the account has no plan', () => {
    openPaywall('plan')
    closePaywall()
    expect(onNoAccess(new Error('offline'), 'lesson')).toBe(false)
    expect(onNoAccess('NO_ACCESS', 'lesson')).toBe(false)
    expect(onNoAccess(Object.assign(new Error('x'), { code: 'NO_ACCESS' }), 'coach')).toBe(true)
    expect(onNoAccess(Object.assign(new Error('x'), { noAccess: true }), 'lesson')).toBe(true)
  })
})
