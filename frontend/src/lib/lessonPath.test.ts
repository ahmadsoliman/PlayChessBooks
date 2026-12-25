// SPDX-License-Identifier: GPL-3.0-or-later
import { afterEach, describe, expect, it } from 'vitest'
import { bookPath } from './importSource'
import { lessonBack, lessonPath } from './lessonPath'

afterEach(() => window.history.replaceState(null, '', '/'))

describe('a lesson opened from a book', () => {
  it('carries its book page in the address, and reads it back', () => {
    const page = bookPath('b1', 12, 'p12-r2')
    window.history.replaceState(null, '', lessonPath('a b', { mode: 'study', back: page }))
    expect(window.location.pathname).toBe('/lesson/a%20b')
    expect(lessonBack()).toBe(page)
  })

  it('keeps it through the move review', () => {
    expect(lessonPath('a', { review: true, back: '/book/b1' })).toBe(
      '/lesson/a/review?back=%2Fbook%2Fb1',
    )
  })
})

describe('a lesson opened any other way', () => {
  it('has no back address, so the default is used', () => {
    expect(lessonPath('a')).toBe('/lesson/a')
    window.history.replaceState(null, '', lessonPath('a', { mode: 'study', back: null }))
    expect(lessonBack()).toBeNull()
  })

  it('never goes back to another site', () => {
    expect(lessonPath('a', { back: '//evil.example' })).toBe('/lesson/a')
    window.history.replaceState(null, '', '/lesson/a?back=https%3A%2F%2Fevil.example')
    expect(lessonBack()).toBeNull()
  })
})
