// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it } from 'vitest'
import fixture from '../fixtures/bishop-vs-pawns.lesson.json'
import type { Lesson, MoveNode } from '../types/lesson'
import { mainBlocks } from './blocks'
import { moveLabel } from './display'
import {
  anchorIndex,
  bookOrder,
  depthOf,
  endOfLine,
  indexTree,
  keyMoments,
  lastSplit,
  mainLineSplit,
  nextAlternative,
  pathTo,
  variationStarts,
} from './tree'

const lesson = fixture as Lesson
const t = indexTree(lesson)

/** Follow SANs from the root, picking the child with that SAN at each step. */
function at(...sans: string[]): MoveNode {
  let n = t.root
  for (const san of sans) {
    const c = n.children.find((x) => x.san === san)
    if (!c) throw new Error(`no ${san} after ${n.san}`)
    n = c
  }
  return n
}

describe('tree utilities', () => {
  it('indexes the main line', () => {
    expect(t.mainLine[1].san).toBe('Ke7')
    expect(t.mainLine.at(-1)!.san).toBe('Kg6')
    expect(t.byId.size).toBe(73)
  })

  it('computes paths and depths', () => {
    const bf7 = at('Ke7', 'Kg6', 'Bf7+')
    expect(pathTo(t, bf7.id).map((n) => n.san)).toEqual(['Ke7', 'Kg6', 'Bf7+'])
    expect(variationStarts(t, bf7.id).map((n) => n.san)).toEqual(['Kg6', 'Bf7+'])
    expect(depthOf(t, bf7.id)).toBe(2)
    expect(depthOf(t, at('Ke7', 'Kg5').id)).toBe(0)
  })

  it('finds the split to go back to, one level at a time', () => {
    const deep = at('Ke7', 'Kg6', 'Bf7+', 'Kg7', 'Bh5')
    const split1 = lastSplit(t, deep.id)!
    expect(split1.san).toBe('Kg6') // position after 2. Kg6, where 2...Bf7+ branched off
    const split2 = lastSplit(t, split1.id)!
    expect(split2.san).toBe('Ke7') // where 2. Kg6 branched off the main line
    expect(lastSplit(t, split2.id)).toBeNull()
    expect(mainLineSplit(t, deep.id)!.san).toBe('Ke7')
  })

  it('finds the next alternative', () => {
    expect(nextAlternative(t, at('Ke7', 'Kg6', 'Bf7+').id)!.san).toBe('Bf3')
    expect(nextAlternative(t, at('Ke7', 'Kg6', 'Bf3').id)).toBeNull()
    const kh4 = at('Ke7', 'Kg5', 'Kf7', 'g4', 'Bf3', 'h5', 'Kg7')
    expect(nextAlternative(t, at(...pathTo(t, kh4.id).map((n) => n.san), 'h6+').id)!.san).toBe(
      'f6+',
    )
  })

  it('anchors variations to the main-line move they replace', () => {
    expect(anchorIndex(t, at('Ke7').id)).toBe(1)
    expect(anchorIndex(t, at('Ke7', 'Kg6', 'Bf7+', 'Kg7').id)).toBe(2) // block of 2. Kg5
  })

  it('lists key moments in book order', () => {
    expect(keyMoments(t).map((n) => moveLabel(t, n, true))).toEqual([
      '2. Kg5',
      '2. Kg6',
      '6. Ke6',
      '4... Kg7',
      '4... Be2',
      '5... Bd1',
      '5... Be4',
      '6. g5',
    ])
    expect(bookOrder(t)).toHaveLength(72)
  })

  it('finds the end of a line', () => {
    expect(endOfLine(t, t.root.id).san).toBe('Kg6')
  })
})

describe('book layout', () => {
  it('groups main-line moves into book lines', () => {
    const blocks = mainBlocks(t.mainLine, t.parent)
    const labels = blocks.map((b) => b.moves.map((n) => n.san).join(' '))
    expect(labels.slice(0, 5)).toEqual(['Ke7', 'Kg5', 'Kf7 g4 Bf3 h5 Kg7', 'Kh4', 'Bd1'])
    expect(blocks[1].alternatives.map((n) => n.san)).toEqual(['Kg6'])
    expect(blocks[3].alternatives.map((n) => n.san)).toEqual(['h6+', 'f6+'])
  })

  it('labels moves like a book', () => {
    expect(moveLabel(t, at('Ke7'), false)).toBe('Ke7')
    expect(moveLabel(t, at('Ke7'), true)).toBe('1... Ke7')
    expect(moveLabel(t, at('Ke7', 'Kg5'), false)).toBe('2. Kg5')
  })
})
