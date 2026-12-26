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
  withEditedParagraph,
  withTurn,
  worseReading,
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

describe('withEditedParagraph', () => {
  const lesson = {
    id: 'l',
    readingNotes: [
      { kind: 'illegalMove', nodeId: 'n2', message: '', move: '2.Kx', sentence: null, span: { paragraph: 1, run: 0, start: 0, end: 4 } },
      { kind: 'illegalMove', nodeId: 'n3', message: '', move: '3.Ky', sentence: null, span: { paragraph: 2, run: 0, start: 0, end: 4 } },
    ],
    reading: {
      paragraphs: [[{ text: '1 e4', bold: true }], [{ text: 'old text', bold: false }], [{ text: '3 Ky', bold: false }]],
      moves: [
        { nodeId: 'n1', span: { paragraph: 0, run: 0, start: 2, end: 4 } },
        { nodeId: 'n9', span: { paragraph: 1, run: 0, start: 0, end: 3 } },
      ],
    },
  } as unknown as Lesson // prettier-ignore

  it('keeps the user text and drops the marks inside it', () => {
    const l = withEditedParagraph(lesson, 1, '**2 Kd2** my note')
    expect(l.reading!.paragraphs[1]).toEqual([
      { text: '2 Kd2', bold: true },
      { text: ' my note', bold: false },
    ])
    expect(l.reading!.moves.map((m) => m.nodeId)).toEqual(['n1'])
    expect(l.readingNotes.map((n) => n.span?.paragraph ?? null)).toEqual([null, 2])
  })

  it('moves the marks after a removed paragraph up one', () => {
    const l = withEditedParagraph(lesson, 1, '')
    expect(l.reading!.paragraphs).toHaveLength(2)
    expect(l.readingNotes[1].span?.paragraph).toBe(1)
  })

  it('switches the side to move, unless that leaves a king in check', () => {
    expect(withTurn('4k3/8/8/3pP3/8/8/8/4K3 w - d6 0 1', 'b')).toBe(
      '4k3/8/8/3pP3/8/8/8/4K3 b - - 0 1',
    )
    expect(withTurn('4k3/8/8/8/8/8/4R3/4K3 b - - 0 1', 'w')).toBeNull()
  })

  it('a new reading is worse with more to check or fewer moves', () => {
    expect(worseReading(good, bad)).toBe(false)
    expect(worseReading(bad, good)).toBe(true)
    expect(worseReading(bad, bad)).toBe(false)
  })
})
