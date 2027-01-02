// SPDX-License-Identifier: GPL-3.0-or-later
import { beforeEach, describe, expect, it } from 'vitest'
import fixture from '../fixtures/repeated-move.lesson.json'
import { useLesson } from '../store/lessonStore'
import type { Lesson, MoveNode } from '../types/lesson'
import { mainBlocks } from './blocks'
import { anyLineHidden, shownChildren, sideLinesHidden, sideLineShown } from './sideLines'
import { node, variationStarts } from './tree'

const s = () => useLesson.getState()
const cur = () => node(s().tree!, s().currentId)
/** The game's move `san` of `ply`. */
const main = (ply: number) => s().tree!.mainLine[ply]
const side = (ply: number, san: string) => main(ply).children.find((c) => c.san === san)!

beforeEach(() => {
  localStorage.clear()
  useLesson.setState({ guess: { enabled: false, side: 'white' }, hideSideLines: false })
  s().load(fixture as Lesson)
})

describe('a lesson whose comments name the next move first', () => {
  it('has the bold moves as its main line', () => {
    const sans = s()
      .tree!.mainLine.slice(1)
      .map((n) => n.san)
    expect(sans).toHaveLength(30)
    expect(sans.slice(10, 16)).toEqual(['Qf3', 'Qf6', 'Qg3', 'h6', 'Nc3', 'Nb4'])
    expect(main(10).children.map((n) => n.san)).toEqual(['Qf3', 'Qh5', 'Nd2'])
  })
})

describe('Hide side lines', () => {
  it('is off at first, and kept when turned on', () => {
    expect(sideLinesHidden()).toBe(false)
    s().setHideSideLines(true)
    expect(sideLinesHidden()).toBe(true)
    s().load(fixture as Lesson)
    expect(s().hideSideLines).toBe(true)
    s().setHideSideLines(false)
    expect(sideLinesHidden()).toBe(false)
  })

  it('leaves only the main move to go on with', () => {
    expect(shownChildren(s(), main(10))).toHaveLength(3)
    s().setHideSideLines(true)
    expect(shownChildren(s(), main(10)).map((n) => n.san)).toEqual(['Qf3'])
    s().goTo(main(10).id)
    s().enterVariation()
    expect(cur()).toBe(main(10))
    s().next()
    expect(cur().san).toBe('Qf3')
  })

  it('takes the board out of a side line, to the main move beside it', () => {
    const line = side(20, 'a3')
    s().goTo(line.children[0].id)
    s().setHideSideLines(true)
    expect(cur().san).toBe('O-O')
    expect(variationStarts(s().tree!, s().currentId)).toHaveLength(0)
  })

  it('knows when it leaves something out', () => {
    expect(anyLineHidden(s())).toBe(false)
    s().setHideSideLines(true)
    expect(anyLineHidden(s())).toBe(true)
    // A lesson with the game alone has nothing to show.
    const alone = structuredClone(fixture) as Lesson
    for (let n = alone.root; n; n = n.children[0]) n.children = n.children.slice(0, 1)
    s().load(alone)
    expect(s().hideSideLines).toBe(true)
    expect(anyLineHidden(s())).toBe(false)
  })

  it('stays where it is on the main line', () => {
    s().goTo(main(12).id)
    s().setHideSideLines(true)
    expect(cur()).toBe(main(12))
  })

  it('shows the side line that a move on the board opens, and only that one', () => {
    s().setHideSideLines(true)
    s().goTo(main(10).id)
    s().playMove('d1h5')
    expect(cur().san).toBe('Qh5')
    expect(sideLineShown(s(), side(10, 'Qh5'))).toBe(true)
    expect(sideLineShown(s(), side(10, 'Nd2'))).toBe(false)
    s().nextAlt()
    expect(cur().san).toBe('Qh5')
    s().backToMainLine()
    expect(cur().san).toBe('Qf3')
    expect(sideLineShown(s(), side(10, 'Qh5'))).toBe(false)
  })

  it('joins the main moves that only side lines kept apart', () => {
    const t = s().tree!
    const lines = (shown?: (n: MoveNode) => boolean) =>
      mainBlocks(t.mainLine, t.parent, shown).map((b) => b.moves.map((n) => n.san))
    expect(lines()).toContainEqual(['Qf3'])
    expect(lines(() => false)).toContainEqual(['Qf3', 'Qf6', 'Qg3', 'h6', 'Nc3'])
  })

  it('Guess the move: a side line move is not opened, and can be guessed again', () => {
    s().goTo(main(10).id)
    s().setGuess({ enabled: true, side: 'white' })
    s().setHideSideLines(true)
    s().playMove('d1h5')
    expect(cur()).toBe(main(10))
    expect(s().guessFeedback).toMatchObject({ kind: 'miss', played: 'Qh5', sideLine: true })
    s().playMove('d1f3')
    expect(cur().san).toBe('Qf3')
    expect(s().guessFeedback).toMatchObject({ kind: 'match' })
    expect(s().guessLog[main(11).id]).toBe('missed')
  })

  it('Explore keeps your own moves, also inside a side line', () => {
    s().setMode('explore')
    s().goTo(side(10, 'Nd2').id)
    s().playMove('a7a6')
    s().setHideSideLines(true)
    expect(cur().san).toBe('a6')
    s().goTo(main(1).id)
    const shown = shownChildren(s(), main(10)).map((n) => n.san)
    expect(shown).toEqual(['Qf3', 'Nd2'])
  })
})
