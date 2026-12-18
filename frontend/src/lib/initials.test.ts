// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it } from 'vitest'
import { initials } from './initials'

describe('initials', () => {
  it('takes the first two words of the name', () => {
    expect(initials({ name: 'Ada Lovelace', email: 'ada@example.com' })).toBe('AL')
    expect(initials({ name: 'magnus', email: null })).toBe('M')
  })
  it('falls back to the email', () => {
    expect(initials({ name: null, email: 'jane.doe@example.com' })).toBe('JD')
    expect(initials({ name: '', email: 'k@example.com' })).toBe('KE')
  })
  it('shows a question mark with nothing to go on', () => {
    expect(initials({ name: null, email: null })).toBe('?')
  })
})
