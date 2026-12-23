// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it } from 'vitest'
import {
  cleanPath,
  readSource,
  referrerSite,
  resetSource,
  setHeard,
  sourceParams,
} from './signupSource'

describe('signup source', () => {
  it('keeps the utm fields and ref of the address the visit started on, and its page', () => {
    resetSource('?utm_source=youtube&utm_campaign=opera-game&ref=abc&other=x')
    expect(readSource()).toEqual({
      utm_source: 'youtube',
      utm_campaign: 'opera-game',
      ref: 'abc',
      landing: '/',
    })
    expect(sourceParams()).toEqual({
      utm_source: 'youtube',
      utm_campaign: 'opera-game',
      ref: 'abc',
      landing: '/',
    })
  })

  it('ignores long or odd values, and still saves the landing page', () => {
    resetSource(`?utm_source=${'x'.repeat(81)}&utm_medium=<script>`, '/pricing')
    expect(readSource()).toEqual({ landing: '/pricing' })
    expect(readSource(new URLSearchParams('next=/library'))).toBeNull()
  })

  it('keeps a Product Hunt visit, by its ref or its referrer', () => {
    resetSource('?ref=producthunt', '/', 'https://www.producthunt.com/', 'playchessbooks.site')
    expect(readSource()).toEqual({ ref: 'producthunt', referrer: 'producthunt', landing: '/' })
    resetSource('', '/sample', 'https://www.producthunt.com/products/x', 'playchessbooks.site')
    expect(readSource()).toEqual({ referrer: 'producthunt', landing: '/sample' })
  })

  it('names the referring site, never its page, and skips this site and odd addresses', () => {
    const own = 'playchessbooks.site'
    expect(referrerSite('https://www.google.co.uk/search?q=x', own)).toBe('google')
    expect(referrerSite('https://t.co/abc', own)).toBe('x')
    expect(referrerSite('https://old.reddit.com/r/chess/comments/1', own)).toBe('reddit')
    expect(referrerSite('https://news.ycombinator.com/item?id=1', own)).toBe('hackernews')
    expect(referrerSite('https://l.instagram.com/?u=x', own)).toBe('instagram')
    expect(referrerSite('https://blog.example.org/post/1', own)).toBe('blog.example.org')
    expect(referrerSite('https://www.playchessbooks.site/pricing', own)).toBeNull()
    expect(referrerSite('android-app://com.google.android.gm', own)).toBeNull()
    expect(referrerSite('', own)).toBeNull()
  })

  it('keeps a page path short and without ids', () => {
    expect(cleanPath('/games/opera-game/play/')).toBe('/games/opera-game/play')
    expect(cleanPath('/lesson/0a1b2c')).toBe('/lesson')
    expect(cleanPath('/book/abc/page/3')).toBe('/book')
    expect(cleanPath('/')).toBe('/')
    expect(cleanPath('/a%20b')).toBeNull()
    expect(cleanPath('/' + 'x'.repeat(90))).toBeNull()
  })

  it('reads the source back from a redirect address', () => {
    resetSource('?utm_source=tiktok', '/games/opera-game', 'https://www.tiktok.com/', 'pcb.site')
    const q = new URLSearchParams({ via: 'google', next: '/library', ...sourceParams() })
    expect(readSource(q)).toEqual({
      utm_source: 'tiktok',
      referrer: 'tiktok',
      landing: '/games/opera-game',
    })
    expect(readSource(new URLSearchParams('referrer=<x>&landing=/a%20b'))).toBeNull()
  })

  it('adds the answer to "Where did you hear about us?", only from the list', () => {
    resetSource('?utm_source=tiktok', '/sample')
    setHeard('friend')
    expect(readSource()).toEqual({ utm_source: 'tiktok', landing: '/sample', heard: 'friend' })
    expect(sourceParams()).toEqual({ utm_source: 'tiktok', landing: '/sample', heard: 'friend' })
    setHeard('<script>')
    expect(readSource()).toEqual({ utm_source: 'tiktok', landing: '/sample' })
    setHeard('youtube')
    setHeard(null)
    expect(readSource()).toEqual({ utm_source: 'tiktok', landing: '/sample' })
  })

  it('carries the answer through a redirect, and drops answers not in the list', () => {
    expect(readSource(new URLSearchParams('via=google&heard=reddit&landing=/'))).toEqual({
      heard: 'reddit',
      landing: '/',
    })
    expect(readSource(new URLSearchParams('heard=elsewhere'))).toBeNull()
  })
})
