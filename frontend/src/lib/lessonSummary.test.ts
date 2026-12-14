// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it } from 'vitest'
import fixture from '../fixtures/bishop-vs-pawns.lesson.json'
import type { Lesson } from '../types/lesson'
import { blocksToText } from './coach'
import { lessonText, missedMoves } from './lessonSummary'
import { indexTree } from './tree'

const lesson = fixture as Lesson
const tree = indexTree(lesson)
const main = tree.mainLine.slice(1)

describe('lessonText', () => {
  it('has the intro, every main-line move with its number and the comments', () => {
    const text = lessonText(lesson, tree)
    const intro = blocksToText(lesson.intro)
    if (intro) expect(text.startsWith(intro)).toBe(true)
    let at = 0
    for (const n of main) {
      const i = text.indexOf(n.san, at)
      expect(i, n.san).toBeGreaterThanOrEqual(0)
      at = i
    }
    expect(text).toMatch(/\d+\.{1,3} \S/)
    const commented = main.find((n) => n.comment.length)
    if (commented) expect(text).toContain(blocksToText(commented.comment).slice(0, 30))
  })

  it('drops side lines first, then comments, and keeps the moves', () => {
    const full = lessonText(lesson, tree)
    const hasVariation = full.includes('(')
    const noSideLines = lessonText(lesson, tree, full.length - 1)
    if (hasVariation) expect(noSideLines).not.toContain('(')
    const movesOnly = main.map((n) => n.san).join(' ').length + main.length * 6
    const short = lessonText(lesson, tree, movesOnly)
    expect(short.length).toBeLessThanOrEqual(movesOnly)
    for (const n of main) expect(short).toContain(n.san)
  })

  it('never goes over the limit', () => {
    expect(lessonText(lesson, tree, 20).length).toBeLessThanOrEqual(20)
  })
})

describe('missedMoves', () => {
  it('lists the main-line moves the user missed, in book order', () => {
    const log = { [main[2].id]: 'missed', [main[0].id]: 'missed', [main[1].id]: 'found' } as const
    expect(missedMoves(tree, log).map((n) => n.id)).toEqual([main[0].id, main[2].id])
  })
})
