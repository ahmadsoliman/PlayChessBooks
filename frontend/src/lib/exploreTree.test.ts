// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it } from 'vitest'
import fixture from '../fixtures/bishop-vs-pawns.lesson.json'
import type { Lesson } from '../types/lesson'
import {
  cleanMoves,
  deleteFrom,
  graftMoves,
  isUserNode,
  newUserMoveId,
  type UserMove,
} from './exploreTree'
import { lessonToPgn } from './pgn'
import { indexTree } from './tree'

const lesson = fixture as Lesson

// From the start (Black to move): 1...Kc6 is not in the book; 1...Ke7 is (n1).
const moves: UserMove[] = [
  { id: 'u:1', parentId: 'n0', uci: 'd7c6' }, // 1...Kc6
  { id: 'u:2', parentId: 'u:1', uci: 'h5g6' }, // 2. Kg6
  { id: 'u:3', parentId: 'n1', uci: 'h5h6' }, // after 1...Ke7: 2. Kh6
]

describe('graftMoves', () => {
  it('adds your moves after the book moves and keeps book ids', () => {
    const root = graftMoves(lesson.root, moves)
    expect(root.children.map((c) => c.id)).toEqual(['n1', 'u:1'])
    expect(root.children[1].san).toBe('Kc6')
    expect(root.children[1].children[0].san).toBe('Kg6')
    const ke7 = root.children[0]
    expect(ke7.children.map((c) => c.id)).toEqual(['n2', 'n48', 'u:3'])
    expect(ke7.children[2].ply).toBe(2)
  })

  it('leaves the book tree itself unchanged', () => {
    const before = JSON.stringify(lesson.root)
    graftMoves(lesson.root, moves)
    expect(JSON.stringify(lesson.root)).toBe(before)
  })

  it('drops illegal moves, moves of a missing parent, and duplicates of book moves', () => {
    const root = graftMoves(lesson.root, [
      { id: 'u:1', parentId: 'n0', uci: 'a1a2' },
      { id: 'u:2', parentId: 'u:1', uci: 'h5g6' },
      { id: 'u:3', parentId: 'gone', uci: 'd7c6' },
      { id: 'u:4', parentId: 'n0', uci: 'd7e7' }, // the book's 1...Ke7
    ])
    expect(root.children.map((c) => c.id)).toEqual(['n1'])
  })

  it('never puts your moves on the main line', () => {
    const t = indexTree({ root: graftMoves(lesson.root, moves) })
    expect(t.mainLine.some(isUserNode)).toBe(false)
    expect(t.byId.has('u:2')).toBe(true)
  })

  it('exports your lines as variations in the PGN', () => {
    const pgn = lessonToPgn({ ...lesson, root: graftMoves(lesson.root, moves) })
    expect(pgn).toContain('( 1... Kc6 2. Kg6 )')
    expect(pgn).toContain('( 2. Kh6 )')
  })
})

describe('editing your moves', () => {
  it('makes ids no node uses', () => {
    expect(newUserMoveId([])).toBe('u:1')
    expect(newUserMoveId(moves)).toBe('u:4')
  })

  it('deletes a move with everything after it', () => {
    expect(deleteFrom(moves, 'u:1').map((m) => m.id)).toEqual(['u:3'])
  })

  it('keeps only well-formed stored moves', () => {
    expect(cleanMoves(null)).toEqual([])
    expect(
      cleanMoves([...moves, { id: 'n9', parentId: 'n0', uci: 'd7c6' }, { id: 'u:9' }, 'x']),
    ).toEqual(moves)
  })
})
