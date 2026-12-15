// SPDX-License-Identifier: GPL-3.0-or-later
// node --experimental-strip-types supabase/functions/trial-reminders/fill.test.ts
import assert from 'node:assert/strict'
import { HTML, SUBJECT } from './email.ts'
import { fill, longDate, money, priceLine } from './fill.ts'

assert.equal(longDate('2026-12-22T11:48:23Z'), '22 December 2026')
assert.equal(money('499', 'USD'), 'US$4.99')
assert.equal(money('3999', 'EUR'), '€39.99')
assert.equal(money('15900', 'INR'), '₹159.00')
assert.equal(money('600', 'JPY'), '¥600')
assert.equal(priceLine('year', null), 'US$39.99 a year')
assert.equal(priceLine('month', { amount: '299', currency: 'USD' }), 'US$2.99 a month')
const values = { SITE: 'https://x.test', END_DATE: '22 December 2026', PRICE: 'US$4.99 a month' }
assert.equal(fill(SUBJECT, values), 'Your PlayChessBooks free week ends on 22 December 2026')
const html = fill(HTML, values)
assert.ok(html.includes('https://x.test/account'))
assert.ok(html.includes('charges US$4.99 a month'))
assert.ok(!/\{\{[A-Z_]+\}\}/.test(html), 'every placeholder filled')
assert.equal(fill('{{PRICE}}', { PRICE: '<b>' }), '&lt;b&gt;')
console.log('trial reminder text: ok')
