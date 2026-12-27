// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it } from 'vitest'
import { pageAt, scrollToShow } from './usePageScroll'

// Ten pages 1000 px tall with 16 px between them, scrolled down by `y`.
const layout = (y: number) => (p: number) => {
  const top = (p - 1) * 1016 - y
  return { top, bottom: top + 1000 } as DOMRect
}

describe('pageAt', () => {
  it('finds the page under the reading line', () => {
    expect(pageAt(300, 10, layout(0))).toBe(1)
    expect(pageAt(300, 10, layout(800))).toBe(2)
    expect(pageAt(300, 10, layout(6200))).toBe(7)
    // In the gap between two pages, the next page.
    expect(pageAt(1008, 10, layout(0))).toBe(2)
    expect(pageAt(300, 10, layout(99999))).toBe(10)
  })
})

describe('scrollToShow', () => {
  it('leaves a border that is in view where it is', () => {
    expect(scrollToShow({ top: 60, bottom: 700 }, 50, 800)).toBe(0)
  })

  it('puts a border that fits in the middle', () => {
    // 300 px tall between 50 and 850: its top goes to 300.
    expect(scrollToShow({ top: 900, bottom: 1200 }, 50, 850)).toBe(600)
    expect(scrollToShow({ top: -400, bottom: -100 }, 50, 850)).toBe(-700)
  })

  it('starts a taller one at its top, right below the header', () => {
    expect(scrollToShow({ top: 500, bottom: 1700 }, 50, 850)).toBe(438)
  })
})
