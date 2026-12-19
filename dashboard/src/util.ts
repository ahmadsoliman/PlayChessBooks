// SPDX-License-Identifier: GPL-3.0-or-later
/** The UTC day of a timestamp, as YYYY-MM-DD. */
export const dayOf = (iso: string | number | Date) => new Date(iso).toISOString().slice(0, 10)

/** The last `n` UTC days, oldest first, today last. */
export function lastDays(n: number, now = Date.now()): string[] {
  return Array.from({ length: n }, (_, i) => dayOf(now - (n - 1 - i) * 86400_000))
}

/** A page path with ids taken out, so /lesson/<uuid> pages count as one. */
export const cleanPath = (p: string) =>
  (p || '/')
    .replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi, ':id')
    .replace(/\/\d{3,}(?=\/|$)/g, '/:n')

/** Adds `n` to `map[key]`. */
export function bump(map: Record<string, number>, key: string, n = 1) {
  map[key] = (map[key] ?? 0) + n
}

/** The `n` largest entries, largest first. */
export const top = (map: Record<string, number>, n = 8) =>
  Object.entries(map)
    .sort((a, b) => b[1] - a[1])
    .slice(0, n)
