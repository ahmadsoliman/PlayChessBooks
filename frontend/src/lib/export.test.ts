// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it } from 'vitest'
import fixture from '../fixtures/bishop-vs-pawns.lesson.json'
import { groupPgn, lichessUrl, movesOnly, pgnFileName } from './export'
import { lessonToPgn } from './pgn'
import { collectionUrl, decodeCollection } from './share'
import type { Lesson } from '../types/lesson'

const lesson = fixture as Lesson

describe('export', () => {
  it('opens Lichess with the moves and the start position, without the author’s text', () => {
    const url = lichessUrl(lesson)
    expect(url.startsWith('https://lichess.org/analysis/pgn/')).toBe(true)
    const pgn = decodeURIComponent(url.slice('https://lichess.org/analysis/pgn/'.length))
    expect(pgn).toContain(`[FEN "${lesson.startFen}"]`)
    expect(pgn).toContain('Kg5')
    expect(pgn).toContain('(') // variations go along
    expect(pgn).not.toContain('{')
    expect(lessonToPgn(movesOnly(lesson))).not.toContain('blockade')
  })

  it('puts a group in one PGN, in reading order, with the author’s text', () => {
    const a = {
      ...lesson,
      id: 'a',
      title: 'A',
      createdAt: '2026-01-02',
      headers: { ...lesson.headers, Round: '2' },
    }
    const b = {
      ...lesson,
      id: 'b',
      title: 'B',
      createdAt: '2026-01-01',
      headers: { ...lesson.headers, Round: '1' },
    }
    const pgn = groupPgn([a, b])
    expect(pgn.match(/\[Event /g)).toHaveLength(2)
    expect(pgn.indexOf('[Round "1"]')).toBeLessThan(pgn.indexOf('[Round "2"]'))
    expect(pgn).toContain('blockade')
    expect(pgnFileName('Endgames: Tal’s attacks!')).toBe('endgames-tals-attacks.pgn')
  })

  it('shares a group as one link, moves only', async () => {
    const url = await collectionUrl('My group', [lesson, { ...lesson, title: 'Second' }])
    const back = await decodeCollection(url.split('#')[1])
    expect(back?.name).toBe('My group')
    expect(back?.lessons.map((l) => l.title)).toEqual([lesson.title, 'Second'])
    expect(back?.lessons[0].intro).toEqual([])
    expect(new Set(back?.lessons.map((l) => l.id)).size).toBe(2)
    expect(await decodeCollection('garbage')).toBeNull()
  })
})
