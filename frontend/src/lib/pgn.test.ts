// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it } from 'vitest'
import fixture from '../fixtures/bishop-vs-pawns.lesson.json'
import expected from '../fixtures/bishop-vs-pawns.expected.pgn?raw'
import type { Lesson } from '../types/lesson'
import { boardOnlyLesson } from './library'
import { lessonToPgn } from './pgn'

const flat = (s: string) => s.split(/\s+/).join(' ').trim()

describe('lessonToPgn', () => {
  it('matches the backend exporter on the fixture', () => {
    expect(flat(lessonToPgn(fixture as Lesson))).toBe(flat(expected))
  })

  it('writes a lesson with no moves', () => {
    const pgn = lessonToPgn(boardOnlyLesson('8/8/8/8/8/8/k7/K7 w - - 0 1'))
    expect(pgn).toContain('[FEN "8/8/8/8/8/8/k7/K7 w - - 0 1"]')
    expect(pgn.trim().endsWith('*')).toBe(true)
  })

  it('balances parentheses and ends with the result', () => {
    const pgn = lessonToPgn(fixture as Lesson)
    expect(pgn.split('(').length).toBe(pgn.split(')').length)
    expect(pgn.trim().endsWith('1-0')).toBe(true)
  })
})
