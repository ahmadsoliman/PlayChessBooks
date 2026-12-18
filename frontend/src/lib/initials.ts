// SPDX-License-Identifier: GPL-3.0-or-later
/** Up to two letters for an account's circle (header, Account page): from the name, else the
 * email. */
export function initials(a: { name?: string | null; email?: string | null }): string {
  return (
    (a.name || a.email || '?')
      .split(/[\s@._-]+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((w) => w[0]!.toUpperCase())
      .join('') || '?'
  )
}
