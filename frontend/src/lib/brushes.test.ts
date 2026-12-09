// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it } from 'vitest'
import { annotationShapes, BRUSHES } from './brushes'

const src = { segmentIndex: 0, rule: 'test' }

describe('annotationShapes', () => {
  it('draws arrows, squares and the prevented sign', () => {
    const shapes = annotationShapes([
      { kind: 'arrow', from: 'e7', to: 'f7', style: 'threat', source: src },
      { kind: 'arrow', from: 'g4', to: 'g5', style: 'prevented', source: src },
      { kind: 'square', square: 'e5', style: 'target', source: src },
    ])
    expect(shapes.map((s) => [s.orig, s.dest, s.brush])).toEqual([
      ['e7', 'f7', 'threat'],
      ['g4', 'g5', 'prevented'],
      ['g5', undefined, undefined],
      ['e5', undefined, 'target'],
    ])
    expect(shapes[2].customSvg?.html).toContain('<line')
  })

  it('has a brush for every annotation style, distinct from the engine', () => {
    for (const style of ['threat', 'idea', 'prevented', 'target', 'good', 'bad'] as const) {
      expect(BRUSHES[style].color).not.toBe(BRUSHES.engine1.color)
    }
  })
})
