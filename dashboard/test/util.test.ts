// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it } from 'vitest'
import { classify } from '../src/sources/gcp'
import { monthlyValue } from '../src/sources/paddle'
import { cleanPath, lastDays, top } from '../src/util'

describe('util', () => {
  it('lists the last days, oldest first', () => {
    expect(lastDays(3, Date.UTC(2026, 11, 19, 10))).toEqual(['2026-12-17', '2026-12-18', '2026-12-19'])
  })
  it('takes ids out of paths', () => {
    expect(cleanPath('/lesson/bfd40440-6522-4f36-8847-17c9f8dce0e6')).toBe('/lesson/:id')
    expect(cleanPath('/book/12345/page')).toBe('/book/:n/page')
    expect(cleanPath('')).toBe('/')
  })
  it('keeps the largest entries', () => {
    expect(top({ a: 1, b: 3, c: 2 }, 2)).toEqual([['b', 3], ['c', 2]])
  })
})

describe('monthlyValue', () => {
  const sub = (amount: string, interval: 'month' | 'year', frequency = 1) =>
    ({ items: [{ quantity: 1, price: { unit_price: { amount, currency_code: 'USD' } } }], billing_cycle: { interval, frequency } }) as never
  it('counts a monthly plan as is and a yearly plan as a twelfth', () => {
    expect(monthlyValue(sub('499', 'month'))).toBe(499)
    expect(monthlyValue(sub('3999', 'year'))).toBeCloseTo(333.25)
  })
})

describe('classify', () => {
  it('sorts log lines by the backend tags', () => {
    expect(classify({ timestamp: '', severity: 'ERROR', textPayload: 'CLIENT_ERROR boom' })).toBe('browser')
    expect(classify({ timestamp: '', severity: 'WARNING', textPayload: 'DAILY_LIMIT_REACHED' })).toBe('limit')
    expect(classify({ timestamp: '', severity: 'WARNING', jsonPayload: { message: 'READ_NO_ACCESS' } })).toBe('paywall')
    expect(classify({ timestamp: '', severity: 'WARNING', textPayload: 'slow' })).toBe('warning')
    expect(classify({ timestamp: '', severity: 'ERROR', textPayload: 'Traceback' })).toBe('error')
  })
})
