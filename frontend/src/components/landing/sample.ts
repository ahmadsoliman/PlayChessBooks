// SPDX-License-Identifier: GPL-3.0-or-later
// The public sample lesson's main line, used by the landing page demos.
import fixture from '../../fixtures/bishop-vs-pawns.lesson.json'
import { NAGS } from '../../lib/nag'
import { moveNumberOf, turnOf } from '../../lib/position'
import type { Lesson, MoveNode } from '../../types/lesson'

const lesson = fixture as Lesson

export interface Ply {
  /** "1..." or "2." when the number is printed before the move. */
  number: string
  /** Figurine SAN with its move-quality glyph, e.g. "♔g5?". */
  text: string
  uci: string
  fenAfter: string
  comment: string
  annotations: MoveNode['annotations']
}

/** "Kf7" → "♔f7": books print one figurine set for both sides. */
export const figurine = (s: string) =>
  s.replace(
    /\b([KQRBN])(?=[a-h1-8x])/g,
    (p) => ({ K: '♔', Q: '♕', R: '♖', B: '♗', N: '♘' })[p] ?? p,
  )

function mainLine(): Ply[] {
  const out: Ply[] = []
  let fen = lesson.startFen
  let n: MoveNode | undefined = lesson.root.children[0]
  while (n) {
    const white = turnOf(fen) === 'white'
    const num = moveNumberOf(fen)
    out.push({
      number: white ? `${num}.` : out.length === 0 ? `${num}...` : '',
      text: figurine(n.san) + n.nags.map((g) => NAGS[g]?.glyph ?? '').join(''),
      uci: n.uci,
      fenAfter: n.fenAfter,
      comment: figurine(n.comment.map((p) => p.segments.map((s) => s.text).join('')).join(' ')),
      annotations: n.annotations,
    })
    fen = n.fenAfter
    n = n.children[0]
  }
  return out
}

export const START_FEN = lesson.startFen
export const MAIN = mainLine()
export const GAME = `${lesson.headers.White} – ${lesson.headers.Black}, ${lesson.headers.Event} ${(lesson.headers.Date ?? '').slice(0, 4)}`

/** FEN before ply `i` (0-based). */
export const fenBefore = (i: number) => (i === 0 ? START_FEN : MAIN[i - 1].fenAfter)
