// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it } from 'vitest'
import { accountOf, safeNext } from './auth'

describe('safeNext', () => {
  it('keeps paths on this site', () => {
    expect(safeNext('/lesson/abc?mode=study')).toBe('/lesson/abc?mode=study')
    expect(safeNext('/account')).toBe('/account')
  })

  it('sends anything else, and the sign-in pages, to the library', () => {
    for (const bad of [null, '', 'https://evil.example', '//evil.example', '/\\evil.example'])
      expect(safeNext(bad)).toBe('/library')
    for (const loop of ['/login', '/signup?next=/x', '/auth/confirm', '/reset-password'])
      expect(safeNext(loop)).toBe('/library')
  })
})

describe('accountOf', () => {
  it('takes the chosen name first, then the one Google gave', () => {
    const user = {
      id: 'u1',
      email: 'a@b.c',
      user_metadata: { full_name: 'Ada Lovelace' },
      app_metadata: { providers: ['email', 'google'] },
    }
    expect(accountOf(user)).toEqual({
      id: 'u1',
      email: 'a@b.c',
      name: 'Ada Lovelace',
      providers: ['email', 'google'],
    })
    expect(
      accountOf({ ...user, user_metadata: { display_name: 'Ada', full_name: 'X' } }).name,
    ).toBe('Ada')
    expect(accountOf({ id: 'u2' })).toEqual({
      id: 'u2',
      email: null,
      name: null,
      providers: ['email'],
    })
  })
})
