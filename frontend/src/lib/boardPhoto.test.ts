// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it } from 'vitest'
import { padBox } from './boardPhoto'

describe('padBox', () => {
  it('adds a small margin around the board', () => {
    const [x0, y0, x1, y1] = padBox([0.2, 0.2, 0.7, 0.6])
    expect(x0).toBeCloseTo(0.18)
    expect(y0).toBeCloseTo(0.184)
    expect(x1).toBeCloseTo(0.72)
    expect(y1).toBeCloseTo(0.616)
  })
  it('stays inside the photo', () => {
    expect(padBox([0, 0, 1, 1])).toEqual([0, 0, 1, 1])
  })
})
