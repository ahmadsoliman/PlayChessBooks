// SPDX-License-Identifier: GPL-3.0-or-later
// Puzzle books (docs/puzzles.md): a diagram with a short task ("White to play", "Mate in 2"),
// and its answer under it, at the foot of the page or in a section of answers. This file holds
// what needs no screen: reading the task, the number and the answer from a page's own text,
// the book's answer as moves, the engine's verdict on another move, and the puzzles of a book
// in reading order.
import { Chess } from 'chess.js'
import type { Score } from './engine/uci'

export type Side = 'w' | 'b'

/** What the reader did with a puzzle, kept in the book (Book.puzzles). */
export interface PuzzleRecord {
  result: 'solved' | 'missed'
  /** The position as the reader confirmed it, so it opens again without reading the board. */
  fen?: string
  at: string
}

/** The task printed with a diagram. */
export interface PuzzleTask {
  /** The line as printed ("White to play and mate in two"); null when none was found. */
  text: string | null
  side: Side | null
  mateIn: number | null
}

const WORD_NUMBERS: Record<string, number> = {
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
}

const TASK =
  /\b(white|black)\b[,]?\s*(?:to\s+(?:move|play)|wins?|mates?|draws?|plays?|moves?)\b[^\n]*|\bmate\s+in\s+(?:\d+|one|two|three|four|five|six|seven|eight)\b[^\n]*/i
const MATE_IN = /\bmate\s+in\s+(\d+|one|two|three|four|five|six|seven|eight)\b/i
/** "1.?" under a diagram: White is to move; "1...?" Black. */
const QUESTION = /^\s*1\s*(\.{3}|…|\.)\s*\?+\s*$/

/** The task among the lines printed with a diagram (under it, and beside or over it). */
export function readTask(lines: string[]): PuzzleTask {
  for (const line of lines) {
    const q = QUESTION.exec(line)
    if (q) return { text: null, side: q[1] === '.' ? 'w' : 'b', mateIn: null }
    const m = TASK.exec(line)
    if (!m) continue
    const text = m[0].trim().replace(/[.:;,]+$/, '')
    const who = /\b(white|black)\b/i.exec(text)?.[1]?.toLowerCase()
    const mate = MATE_IN.exec(text)?.[1]?.toLowerCase()
    return {
      text,
      side: who === 'white' ? 'w' : who === 'black' ? 'b' : null,
      mateIn: mate ? (WORD_NUMBERS[mate] ?? Number(mate)) : null,
    }
  }
  return { text: null, side: null, mateIn: null }
}

const ROMAN: Record<string, number> = { I: 1, V: 5, X: 10, L: 50, C: 100, D: 500, M: 1000 }
function fromRoman(s: string): number | null {
  let n = 0
  const up = s.toUpperCase()
  for (let i = 0; i < up.length; i++) {
    const v = ROMAN[up[i]]
    if (!v) return null
    const next = ROMAN[up[i + 1]] ?? 0
    n += v < next ? -v : v
  }
  return n > 0 ? n : null
}

const LABELLED =
  /^\s*(?:(?:no|nr|problem|puzzle|exercise|diagram|position|test|ex)\.?\s*)\(?(\d{1,4}|[IVXLC]{1,8})\)?\s*[.:]?(?:\s|$)/i
const BARE = /^\s*\(?(\d{1,4})\)?[.:]?(?:\s|$)/
const MOVE_AFTER = /^\s*\(?\d{1,4}\)?\s*\.\s*(?:\.\.)?\s*(?:[KQRBN]|[a-h][1-8x]|O-O)/

/** The puzzle's number, from the lines over its diagram first ("No. 12", "12", "Problem XII"),
 * then from those under it. */
export function puzzleNumber(above: string[], below: string[] = []): string | null {
  for (const line of [...[...above].reverse(), ...below.slice(0, 1)]) {
    const l = LABELLED.exec(line)
    if (l) {
      const n = /^\d+$/.test(l[1]) ? Number(l[1]) : fromRoman(l[1])
      if (n) return String(n)
    }
    if (MOVE_AFTER.test(line)) continue
    const b = BARE.exec(line)
    if (b) return String(Number(b[1]))
  }
  return null
}

/** Chess fonts print pieces as symbols: the common ones as letters, and "mate" as #. */
export function plainMoves(text: string): string {
  return text
    .replace(/[¢♔♚]/g, 'K')
    .replace(/[£♕♛]/g, 'Q')
    .replace(/[¦♖♜]/g, 'R')
    .replace(/[¥♗♝]/g, 'B')
    .replace(/[¤♘♞]/g, 'N')
    .replace(/[♙♟]/g, '')
    .replace(/†/g, '+')
    .replace(/‡/g, '#')
    .replace(/×/g, 'x')
    .replace(/\u00a0/g, ' ')
}

/** Who moves first in an answer, from how its first move is numbered: "30...Rxh2" is Black. */
export function answerSide(text: string): Side | null {
  const m = /(\d+)\s*(\.\.\.|…|\.)\s*(?=[KQRBNa-hO0¢£¦¥¤♔-♟])/.exec(plainMoves(text))
  return m ? (m[2] === '.' ? 'w' : 'b') : null
}

const RESULT = /^(\*|1-0|0-1|½-½|1\/2-1\/2|0–1|1–0)$/
const SAN =
  /^(?:[KQRBN][a-h]?[1-8]?x?[a-h][1-8]|[a-h](?:x[a-h])?[1-8](?:=?[QRBN])?|O-O(?:-O)?|0-0(?:-0)?)[+#]?$/

/**
 * The book's answer as moves from `fen`: the first legal move in the text and those right after
 * it, until the text goes on with words. A first move that is legal only for the other side
 * tells who is to move: `side` says so.
 */
export function answerLine(fen: string, text: string): { moves: string[]; side: Side } | null {
  const tokens = plainMoves(text)
    .replace(/([.…])(?=[KQRBNa-hO0])/g, '$1 ')
    .split(/\s+/)
  const sides: Side[] = [fen.split(' ')[1] === 'b' ? 'b' : 'w']
  sides.push(sides[0] === 'w' ? 'b' : 'w')
  for (const side of sides) {
    const parts = fen.split(' ')
    parts[1] = side
    if (side !== sides[0]) parts[3] = '-'
    let game: Chess
    try {
      game = new Chess(parts.join(' '))
    } catch {
      continue
    }
    const moves: string[] = []
    for (const raw of tokens) {
      if (!raw) continue
      if (/^\(?\d+\)?\s*(\.{1,3}|…)?$/.test(raw)) continue // a move number, or the entry's
      if (RESULT.test(raw)) {
        if (moves.length) break
        continue
      }
      const t = raw
        .replace(/^[(["']+|[)\]"',;:]+$/g, '')
        .replace(/[!?]+/g, '')
        .replace(/(?:\+[-–]|[-–]\+|[±∓⩲⩱∞]|=)$/, '')
        .replace(/^0-0-0/, 'O-O-O')
        .replace(/^0-0/, 'O-O')
      if (t === 'mate' || t === '#') continue
      if (!SAN.test(t)) {
        if (moves.length && /[a-z]{2,}/i.test(t)) break
        continue
      }
      try {
        moves.push(game.move(t).san)
      } catch {
        if (moves.length) break
      }
    }
    if (moves.length) return { moves, side }
  }
  return null
}

/**
 * Answers printed together, by the puzzle's number: "(12) 1.Qh7+ Kxh7 2.Rh3#", "12) Qh7+",
 * or "12. Smith – Jones, 1960" over its moves. Lines under an entry belong to it.
 */
export function answersFromLines(lines: string[]): Record<string, string> {
  const out: Record<string, string> = {}
  let at: string | null = null
  let last = 0
  const start = (n: number, rest: string) => {
    at = String(n)
    last = n
    out[at] = rest.trim()
  }
  // A line may hold several short answers: "(52) 1.Nf7+ (53) 1.Qxe8+".
  const pieces = lines.flatMap((l) => {
    const line = l.replace(/\r/g, '')
    return /^\s*\(\d/.test(line) ? line.split(/(?=\(\d{1,4}\)\s)/) : [line]
  })
  // One book numbers its answers one way: "(12)" or "12." (or "12)"), not both.
  let style: 'paren' | 'dot' | null = null
  for (const line of pieces) {
    // Answers count up, with a few missing at most: "(6) 1862" in a game's heading is no answer.
    const next = (n: number) => at === null || (n > last && n <= last + 5)
    const paren = /^\s*\((\d{1,4})\)\s*(.*)$/.exec(line) ?? /^\s*(\d{1,4})\)\s+(.*)$/.exec(line)
    if (paren && style !== 'dot' && next(Number(paren[1]))) {
      style = 'paren'
      start(Number(paren[1]), paren[2])
      continue
    }
    const dot = /^\s*(\d{1,4})\.\s+(.*)$/.exec(line)
    if (dot && style !== 'paren' && next(Number(dot[1]))) {
      const n = Number(dot[1])
      const moveFirst = /^(?:\.\.)?\s*(?:[KQRBN¢£¦¥¤]|[a-h][1-8x]|O-O|0-0)/.test(dot[2])
      // "12. Qh7+" is answer 12 only where the numbers count up by one; else it is a move number.
      if (!moveFirst || n === last + 1 || at === null) {
        style = 'dot'
        start(n, dot[2])
        continue
      }
    }
    if (at !== null && line.trim()) out[at] = `${out[at]} ${line.trim()}`.trim()
  }
  return out
}

/** A score from the side to move's point of view before its move (`mover`), for comparing. */
export function forMover(score: Score, mover: Side): Score {
  const sign = mover === 'w' ? 1 : -1
  return 'mate' in score ? { mate: score.mate * sign } : { cp: score.cp * sign }
}

const asCp = (s: Score) =>
  'mate' in s ? (s.mate > 0 ? 100000 - 100 * s.mate : -100000 - 100 * s.mate) : s.cp

/**
 * Whether a move the book doesn't give is as good, by the engine: `best` scores the position
 * before it, `after` the position after it, both from the mover's point of view. A mate must
 * stay a mate in as many moves or fewer; otherwise the move may give up little of the best score,
 * and a winning position must stay clearly winning.
 */
export function asGood(best: Score, after: Score): boolean {
  if ('mate' in best && best.mate > 0)
    return 'mate' in after && after.mate > 0 && after.mate <= best.mate
  const [b, a] = [asCp(best), asCp(after)]
  const margin = Math.max(60, Math.abs(b) * 0.25)
  return a >= b - margin && (b < 200 || a >= 150)
}

/** The first move of a line as squares, for a hint: the piece to move. */
export function fromSquare(fen: string, san: string): string | null {
  try {
    return new Chess(fen).move(san).from
  } catch {
    return null
  }
}
