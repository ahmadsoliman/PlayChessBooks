// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it } from 'vitest'
import { sideShift } from './keepInView'

describe('sideShift', () => {
  it('leaves a menu that fits alone', () => expect(sideShift(20, 260, 400)).toBe(0))
  it('moves a menu off the left edge to the right', () =>
    expect(sideShift(-120, 120, 400)).toBe(128))
  it('moves a menu off the right edge to the left', () =>
    expect(sideShift(300, 540, 400)).toBe(-148))
  it('lines a too-wide menu up with the left edge', () => expect(sideShift(-50, 500, 400)).toBe(58))
})
