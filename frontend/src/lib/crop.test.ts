// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it } from 'vitest'
import { cropPixels, dragCrop, FULL, isFull, MIN_SIDE, type Crop } from './crop'

const close = (a: Crop, b: Crop) => a.forEach((v, i) => expect(v).toBeCloseTo(b[i]))

describe('dragCrop', () => {
  it('moves a corner and leaves the opposite one', () => {
    close(dragCrop(FULL, 'nw', 0.2, 0.1), [0.2, 0.1, 1, 1])
    close(dragCrop(FULL, 'se', -0.3, -0.4), [0, 0, 0.7, 0.6])
  })
  it('moves only one side for an edge', () => {
    close(dragCrop(FULL, 'e', -0.25, 0.3), [0, 0, 0.75, 1])
    close(dragCrop(FULL, 'n', 0.3, 0.2), [0, 0.2, 1, 1])
  })
  it('keeps the crop inside the photo', () => {
    close(dragCrop([0.1, 0.1, 0.5, 0.5], 'nw', -1, -1), [0, 0, 0.5, 0.5])
    close(dragCrop([0.1, 0.1, 0.5, 0.5], 'se', 2, 2), [0.1, 0.1, 1, 1])
  })
  it('never makes the crop smaller than the minimum or turns it inside out', () => {
    const [x0, y0, x1, y1] = dragCrop([0.2, 0.2, 0.6, 0.6], 'w', 0.9, 0)
    expect(x1 - x0).toBeCloseTo(MIN_SIDE)
    expect([y0, y1]).toEqual([0.2, 0.6])
    const c = dragCrop([0.2, 0.2, 0.6, 0.6], 'sw', 0.9, -0.9)
    expect(c[2] - c[0]).toBeCloseTo(MIN_SIDE)
    expect(c[3] - c[1]).toBeCloseTo(MIN_SIDE)
  })
  it('moves the whole crop without changing its size, stopping at the edges', () => {
    close(dragCrop([0.2, 0.2, 0.6, 0.5], 'move', 0.1, 0.1), [0.3, 0.3, 0.7, 0.6])
    close(dragCrop([0.2, 0.2, 0.6, 0.5], 'move', 0.9, -0.9), [0.6, 0, 1, 0.3])
  })
})

describe('cropPixels', () => {
  it('turns fractions into whole pixels', () => {
    expect(cropPixels([0.25, 0.1, 0.75, 0.9], 400, 200)).toEqual([100, 20, 200, 160])
  })
  it('is at least one pixel and stays inside the image', () => {
    expect(cropPixels([0.999, 0.999, 1, 1], 10, 10)).toEqual([9, 9, 1, 1])
  })
})

describe('isFull', () => {
  it('knows the whole photo from a crop', () => {
    expect(isFull(FULL)).toBe(true)
    expect(isFull([0, 0, 1, 0.9])).toBe(false)
  })
})
