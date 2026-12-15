// SPDX-License-Identifier: GPL-3.0-or-later
// The reminder's text for one reader: the end date and what the first charge will be.

/** "17 December 2026", in UTC so it matches the date Paddle uses. */
export function longDate(iso: string): string {
  return new Date(iso).toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  })
}

/** Paddle's amount in the currency's smallest unit ("499", "USD") as "US$4.99". */
export function money(minor: string, currency: string): string {
  const digits = new Intl.NumberFormat('en', { style: 'currency', currency }).resolvedOptions()
    .maximumFractionDigits ?? 2
  return new Intl.NumberFormat('en', { style: 'currency', currency, currencyDisplay: 'symbol' })
    .format(Number(minor) / 10 ** digits)
    .replace(/^\$/, 'US$')
}

/** "US$4.99 a month", or the list price when Paddle's own figure isn't known. */
export function priceLine(interval: string | null, total: { amount: string; currency: string } | null): string {
  const per = interval === 'year' ? 'a year' : 'a month'
  if (total) return `${money(total.amount, total.currency)} ${per}`
  return interval === 'year' ? 'US$39.99 a year' : 'US$4.99 a month'
}

const escape = (s: string) =>
  s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!)

export function fill(template: string, values: Record<string, string>): string {
  return template.replace(/\{\{([A-Z_]+)\}\}/g, (all, key: string) =>
    key in values ? escape(values[key]) : all,
  )
}
