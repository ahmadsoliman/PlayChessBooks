// SPDX-License-Identifier: GPL-3.0-or-later
import { beforeEach, describe, expect, it } from 'vitest'
import plain from '../fixtures/bishop-vs-pawns.lesson.json'
import fixture from '../fixtures/intro-line.lesson.json'
import { introHidden, useLesson } from '../store/lessonStore'
import type { Lesson } from '../types/lesson'
import { mainBlocks } from './blocks'
import { blocksToText } from './coach'
import { lastMoveLabel } from './display'
import { hasIntro, introLines, introText, leadIn, markIntroLines } from './intro'
import { lessonText } from './lessonSummary'
import { anchorIndex, bookOrder, indexTree } from './tree'

const lesson = fixture as Lesson
const tree = indexTree(lesson)
const [line] = introLines(lesson.root)

describe('the introduction', () => {
  it('holds the side lines printed before the first move', () => {
    expect(introLines(lesson.root).map((n) => n.san)).toEqual(['Qxh4'])
    expect(lesson.root.children.map((n) => n.san)).toEqual(['Bf3', 'Qxh4', 'Nf4'])
    expect(blocksToText(leadIn(lesson.root))).toBe('Black saw further:')
    expect(blocksToText(introText(lesson))).toContain('who had just played 12.Qe1')
    expect(lastMoveLabel(lesson.lastMove!)).toBe('12. Qe1')
  })

  it('counts even when the lesson has no introduction text of its own', () => {
    expect(lesson.intro).toEqual([])
    expect(hasIntro(lesson)).toBe(true)
    expect(introLines((plain as Lesson).root)).toEqual([])
  })

  it('comes before the first move in book order, and under no move', () => {
    expect(bookOrder(tree).map((n) => n.san)).toEqual([
      ...['Qxh4', 'f4', 'Bf3', 'Nf4'],
      ...['Bc1', 'Qxh4', 'h3', 'Nf4', 'Bxf3', 'Qxh3'],
    ])
    expect(mainBlocks(tree.mainLine, tree.parent)[0].alternatives.map((n) => n.san)).toEqual([
      'Nf4',
    ])
    const text = lessonText(lesson, tree)
    expect(text.indexOf('13. f4')).toBeLessThan(text.indexOf('Bf3'))
    expect(text.match(/12\.\.\. Qxh4/g)).toHaveLength(1)
  })

  it('is worked out from the page text for lessons read before it was marked', () => {
    const old = structuredClone(lesson)
    old.root.children.forEach((n) => delete n.beforeMain)
    expect(introLines(markIntroLines(old).root).map((n) => n.san)).toEqual(['Qxh4'])
    old.reading = null
    expect(markIntroLines(old)).toBe(old)
  })
})

describe('opening a side line of the introduction', () => {
  beforeEach(() => useLesson.getState().load(lesson))

  it.each([true, false])('keeps the first move hidden (guessing: %s)', (enabled) => {
    const s = useLesson.getState()
    s.setGuess({ enabled })
    expect(introHidden(useLesson.getState())).toBe(true)
    s.goTo(line.id)
    expect(useLesson.getState().revealedMain).toBe(0)
    expect(anchorIndex(tree, line.id)).toBe(0)
    expect(useLesson.getState().introShown).toBe(true)
  })
})
