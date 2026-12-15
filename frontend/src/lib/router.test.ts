// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it } from 'vitest'
import { isPublic, parseRoute } from './router'

describe('parseRoute', () => {
  it('maps paths to screens', () => {
    expect(parseRoute('/')).toEqual({ name: 'home' })
    expect(parseRoute('/library')).toEqual({ name: 'library' })
    expect(parseRoute('/import')).toEqual({ name: 'import' })
    expect(parseRoute('/import/review')).toEqual({ name: 'review' })
    expect(parseRoute('/book')).toEqual({ name: 'book', id: null })
    expect(parseRoute('/book/b%201')).toEqual({ name: 'book', id: 'b 1' })
    expect(parseRoute('/about')).toEqual({ name: 'about' })
    expect(parseRoute('/board')).toEqual({ name: 'board' })
    expect(parseRoute('/lesson/abc')).toEqual({ name: 'lesson', id: 'abc' })
    expect(parseRoute('/lesson/abc/review')).toEqual({ name: 'movesReview', id: 'abc' })
    expect(parseRoute('/sample')).toEqual({ name: 'sample' })
    expect(parseRoute('/lesson/sample')).toEqual({ name: 'sample' })
    expect(parseRoute('/analysis')).toEqual({ name: 'analysis' })
    expect(parseRoute('/play')).toEqual({ name: 'play' })
    expect(parseRoute('/reset-password')).toEqual({ name: 'resetPassword' })
    expect(parseRoute('/auth/confirm')).toEqual({ name: 'confirm' })
    expect(parseRoute('/account')).toEqual({ name: 'account' })
    expect(parseRoute('/privacy')).toEqual({ name: 'privacy' })
    expect(parseRoute('/terms/')).toEqual({ name: 'terms' })
    expect(parseRoute('/nope')).toEqual({ name: 'home' })
  })

  it('keeps only the landing, about, legal, sign-in and sample screens public', () => {
    expect(isPublic(parseRoute('/sample'))).toBe(true)
    expect(isPublic(parseRoute('/privacy'))).toBe(true)
    expect(isPublic(parseRoute('/terms'))).toBe(true)
    expect(isPublic(parseRoute('/reset-password'))).toBe(true)
    expect(isPublic(parseRoute('/auth/confirm'))).toBe(true)
    expect(isPublic(parseRoute('/account'))).toBe(false)
    expect(isPublic(parseRoute('/lesson/abc'))).toBe(false)
    expect(isPublic(parseRoute('/library'))).toBe(false)
    expect(isPublic(parseRoute('/analysis'))).toBe(false)
    expect(isPublic(parseRoute('/play'))).toBe(false)
  })
})

describe('pricing', () => {
  it('is its own public page', () => {
    expect(parseRoute('/pricing')).toEqual({ name: 'pricing' })
    expect(isPublic(parseRoute('/pricing'))).toBe(true)
  })
})
