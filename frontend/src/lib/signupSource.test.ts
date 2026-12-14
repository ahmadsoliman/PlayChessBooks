// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it } from 'vitest'
import { readSource, resetSource, sourceParams } from './signupSource'

describe('signup source', () => {
  it('keeps the utm fields and ref of the address the visit started on', () => {
    resetSource('?utm_source=youtube&utm_campaign=opera-game&ref=abc&other=x')
    expect(readSource()).toEqual({ utm_source: 'youtube', utm_campaign: 'opera-game', ref: 'abc' })
    expect(sourceParams()).toEqual({
      utm_source: 'youtube',
      utm_campaign: 'opera-game',
      ref: 'abc',
    })
  })

  it('ignores long or odd values, and nothing at all', () => {
    resetSource(`?utm_source=${'x'.repeat(81)}&utm_medium=<script>`)
    expect(readSource()).toBeNull()
    expect(sourceParams()).toEqual({})
    expect(readSource(new URLSearchParams('next=/library'))).toBeNull()
  })
})
