// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it } from 'vitest'
import misread from '../../e2e/fixtures/review/misread.json'
import fixed from '../../e2e/fixtures/review/fixed.json'
import type { Lesson } from '../types/lesson'
import {
  countMoves,
  legalTyped,
  likelyMoves,
  markdownRuns,
  mergeReread,
  paragraphMarkdown,
  pieces,
  problemNotes,
  replaceParagraph,
  replaceSpan,
} from './moveReview'

const bad = misread as Lesson
const good = fixed as Lesson

describe('move review', () => {
  it('cuts the text into read moves, the misread move, and the unread rest of its line', () => {
    const all = pieces(bad).flat()
    const problem = all.filter((p) => p.kind === 'problem')
    expect(problem.map((p) => p.text)).toEqual(['g5'])
    // The main line after 3 g5 is not read: its moves are marked as unread.
    const unread = all.filter((p) => p.kind === 'unread').map((p) => p.text)
    expect(unread).toContain('h5')
    // Pieces give back the text exactly.
    const text = pieces(bad).map((ps) => ps.map((p) => p.text).join(''))
    expect(text).toEqual(bad.reading!.paragraphs.map((runs) => runs.map((r) => r.text).join('')))
    expect(
      pieces(good)
        .flat()
        .some((p) => p.kind === 'problem' || p.kind === 'unread'),
    ).toBe(false)
  })

  it('replaces the misread move in the text', () => {
    const { note } = problemNotes(bad)[0]
    const paragraphs = replaceSpan(bad.reading!, note.span!, 'g4')
    const p = note.span!.paragraph
    expect(paragraphs[p].map((r) => r.text).join('')).toContain('3 g4')
    expect(paragraphs.length).toBe(bad.reading!.paragraphs.length)
  })

  it('edits a paragraph as text with bold marks', () => {
    const runs = [
      { text: '1 e4 ', bold: true },
      { text: 'is best', bold: false },
    ]
    expect(paragraphMarkdown(runs)).toBe('**1 e4 **is best')
    expect(markdownRuns('**1 e4** e5')).toEqual([
      { text: '1 e4', bold: true },
      { text: ' e5', bold: false },
    ])
    const reading = { paragraphs: [runs, [{ text: 'x', bold: false }]], moves: [] }
    expect(replaceParagraph(reading, 1, '')).toHaveLength(1)
  })

  it('checks typed moves and suggests look-alike legal moves', () => {
    const start = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1'
    expect(legalTyped(start, '♘f3')).toBe('Nf3')
    expect(legalTyped(start, '1. e4!')).toBe('e4')
    expect(legalTyped(start, 'g1f3')).toBe('Nf3')
    expect(legalTyped(start, 'Ke2')).toBeNull()
    expect(likelyMoves(start, 'Bf3')).toEqual(['Nf3', 'f3'])
  })

  it('keeps the saved lesson’s identity when the text is read again', () => {
    const merged = mergeReread({ ...bad, id: 'mine', title: 'My title' }, good)
    expect(merged.id).toBe('mine')
    expect(merged.title).toBe('My title')
    expect(countMoves(merged)).toBeGreaterThan(countMoves(bad))
  })
})
