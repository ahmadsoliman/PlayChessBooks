// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it } from 'vitest'
import type { MoveNode } from '../types/lesson'
import { lessonToPgn } from './pgn'
import { endLabel, pgnAt, readPgn } from './pgnRead'

const load = (text: string) => {
  const r = readPgn(text)
  if (!r.ok) throw new Error(r.error)
  return r.pgn
}
const error = (text: string) => {
  const r = readPgn(text)
  return r.ok ? null : r.error
}
const main = (root: MoveNode) => {
  const out: string[] = []
  for (let n = root.children[0]; n; n = n.children[0]) out.push(n.san)
  return out.join(' ')
}
const says = (n: MoveNode) =>
  n.comment.map((b) => b.segments.map((s) => s.text).join('')).join(' | ')

describe('readPgn', () => {
  it('reads bare moves and ends on the last position', () => {
    const p = load('1.e4 e5 2. Nf3 Nc6 3.Bb5')
    expect(main(p.lesson.root)).toBe('e4 e5 Nf3 Nc6 Bb5')
    expect(endLabel(p)).toBe('3. Bb5')
    expect(endLabel(load('1. e4 e5'))).toBe('1... e5')
    expect(p.end.fenAfter).toBe('r1bqkbnr/pppp1ppp/2n5/1B2p3/4P3/5N2/PPPP1PPP/RNBQK2R b KQkq - 3 3')
    expect(p.lesson.title).toBe('Your game')
  })

  it('keeps tags, comments, symbols and nested variations', () => {
    const p = load(`[Event "?"]
[White "Tal"]
[Black "Smyslov"]
[Date "????.??.??"]
[Result "1-0"]

{ A sharp game. } 1. e4 {[%clk 0:05:00] King's pawn} c6 $6 (1... e5!? 2. Nf3 (2. f4 {the gambit}) 2... Nc6)
({Or} 1... c5) 2. d4! ; a rest-of-line note
d5 +- 1-0`)
    const { root, headers, intro, title } = p.lesson
    expect(title).toBe('Tal – Smyslov')
    expect(headers).toEqual({ White: 'Tal', Black: 'Smyslov', Result: '1-0' })
    expect(intro).toHaveLength(1)
    expect(main(root)).toBe('e4 c6 d4 d5')
    const e4 = root.children[0]
    expect(says(e4)).toBe("King's pawn")
    expect(e4.children.map((c) => c.san)).toEqual(['c6', 'e5', 'c5'])
    expect(e4.children[0].nags).toEqual([6])
    expect(e4.children[1].nags).toEqual([5])
    expect(e4.children[1].children.map((c) => c.san)).toEqual(['Nf3', 'f4'])
    expect(e4.children[1].isMainLine).toBe(false)
    expect(e4.children[2].preComment).toHaveLength(1)
    expect(says(e4.children[0].children[0])).toBe('a rest-of-line note')
  })

  it('reads back what Copy PGN writes', () => {
    const text = lessonToPgn(
      load('1. e4 {Best} e5 (1... c5 {Sicilian} 2. Nf3) 2. Nf3 $1 Nc6 1/2-1/2').lesson,
    )
    expect(lessonToPgn(load(text).lesson)).toBe(text)
  })

  it('starts from the FEN tag', () => {
    const p = load('[FEN "4k3/8/8/8/8/8/4P3/4K3 b - - 3 40"]\n[SetUp "1"]\n\n40... Kd7 41. e4 *')
    expect(p.lesson.startFen).toBe('4k3/8/8/8/8/8/4P3/4K3 b - - 3 40')
    expect(main(p.lesson.root)).toBe('Kd7 e4')
    expect(p.lesson.headers.FEN).toBeUndefined()
    expect(error('[FEN "8/8/8/8/8/8/8/8 w - - 0 1"]\n\n1. e4')).toMatch(/not legal/)
  })

  it('reads castling with zeros, promotions and figurines', () => {
    expect(main(load('1. e4 e5 2. ♘f3 ♞c6 3. ♗c4 ♝c5 4. 0-0').lesson.root)).toBe(
      'e4 e5 Nf3 Nc6 Bc4 Bc5 O-O',
    )
    expect(main(load('[FEN "7k/P7/8/8/8/8/8/K7 w - - 0 1"]\n\n1. a8=Q+').lesson.root)).toBe('a8=Q+')
  })

  it('keeps the moves before one that cannot be played', () => {
    const p = load('1. e4 e5 2. Ke3 Nc6 (2... d6) 3. Nf3')
    expect(main(p.lesson.root)).toBe('e4 e5')
    expect(p.stoppedAt).toBe('2. Ke3')
    const v = load('1. e4 e5 (1... Kd4 2. d4) 2. Nf3 (2. -- Nc6) Nc6')
    expect(main(v.lesson.root)).toBe('e4 e5 Nf3 Nc6')
    expect([v.cutVariations, v.stoppedAt]).toEqual([2, null])
  })

  it('loads the first of several games', () => {
    const g = (w: string, m: string) => `[White "${w}"]\n[Black "B"]\n\n${m}\n\n`
    const p = load(g('A', '1. d4 d5 1-0') + g('C', '1. e4 0-1') + g('D', '1. c4 *'))
    expect(p.lesson.headers.White).toBe('A')
    expect(main(p.lesson.root)).toBe('d4 d5')
    expect(p.games).toBe(3)
  })

  it('says why nothing was loaded', () => {
    expect(error('[White "A"]\n\n*')).toBe('No moves found in this PGN.')
    expect(error('1. e5')).toContain('1. e5')
  })

  it('goes with the board only while it shows the last position', () => {
    const p = load('1. e4')
    expect(pgnAt(p, 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1')).toBe(p)
    expect(pgnAt(p, 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 1')).toBeNull()
  })
})
