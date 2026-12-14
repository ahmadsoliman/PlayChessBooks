// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it } from 'vitest'
import fixture from '../fixtures/bishop-vs-pawns.lesson.json'
import { indexTree } from './tree'
import { addMove, replaceMove, typedMove, type FixResult } from './fixMove'
import type { Lesson } from '../types/lesson'

const lesson = fixture as Lesson
const main = (l: Lesson) => indexTree(l).mainLine.slice(1)

describe('fix a misread move', () => {
  it('replaces the move and plays the later moves again from their text', () => {
    const [ke7, kg5] = main(lesson)
    // Black's first move read as Ke7 but was really Ke8: White's Kg5 still fits; Kf7 too.
    const r = replaceMove(lesson, ke7.id, 'd7e8') as FixResult
    const after = main(r.lesson)
    expect(after[0].san).toBe('Ke8')
    expect(after[0].id).toBe(ke7.id)
    expect(after[1].id).toBe(kg5.id)
    expect(after[1].fenAfter).not.toBe(kg5.fenAfter)
    expect(lesson.root.children[0].san).toBe('Ke7') // the lesson itself is untouched
  })

  it('removes later moves that no longer fit, and counts them', () => {
    const [ke7] = main(lesson)
    // Kc7 makes ...Kf7 (the next Black move) impossible.
    const r = replaceMove(lesson, ke7.id, 'd7c7') as FixResult
    expect(r.dropped).toBeGreaterThan(0)
    expect(main(r.lesson).map((n) => n.san)).toEqual(['Kc7', 'Kg5'])
  })

  it('refuses an illegal move, the same move, or one that is already a side line', () => {
    const [, kg5] = main(lesson)
    expect(replaceMove(lesson, kg5.id, 'h5h8')).toBe('illegal')
    expect(replaceMove(lesson, kg5.id, 'h5g5')).toBe('same')
    expect(replaceMove(lesson, kg5.id, 'h5g6')).toBe('sibling') // 2. Kg6 is the side line
  })
})

describe('add a move the reader could not play', () => {
  it('adds it as the main move where the line stopped, and drops the reading note', () => {
    const line = main(lesson)
    const last = line[line.length - 1]
    const withNote: Lesson = {
      ...lesson,
      readingNotes: [
        { kind: 'illegalMove', nodeId: last.id, message: '', move: 'Kg8', sentence: null },
      ],
    }
    const r = addMove(withNote, last.id, typedMove(last.fenAfter, 'Kg8')!, 0) as FixResult
    const after = main(r.lesson)
    expect(after[after.length - 1].san).toBe('Kg8')
    expect(after[after.length - 1].isMainLine).toBe(true)
    expect(r.lesson.readingNotes).toEqual([])
    expect(new Set(indexTree(r.lesson).byId.keys()).size).toBe(indexTree(r.lesson).byId.size)
  })
})

describe('typed moves', () => {
  it('reads SAN with numbers and symbols, or coordinates', () => {
    const fen = lesson.startFen
    expect(typedMove(fen, '1... Ke7!')).toBe('d7e7')
    expect(typedMove(fen, 'd7e8')).toBe('d7e8')
    expect(typedMove(fen, 'Qh5')).toBeNull()
  })
})
