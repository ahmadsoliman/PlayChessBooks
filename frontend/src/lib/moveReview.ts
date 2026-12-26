// SPDX-License-Identifier: GPL-3.0-or-later
// The move review (components/review): the page text as read, cut into plain text, moves that
// were read, moves that could not be read, and move-like words after them that were not read.
// A fix replaces the printed move in the text and the server reads the text again
// (POST /reread), so every move is checked again. Pure helpers, no React.
import { Chess, type Square } from 'chess.js'
import type { Lesson, PageReading, ReadingNote, TextRun, TextSpan } from '../types/lesson'
import { buildFen, isLegal, parseFen, type Side } from './boardEdit'
import { playSan, playUci } from './position'

export type Piece =
  | { kind: 'text'; text: string; bold: boolean }
  /** A move that was read: `nodeId` is its move in the lesson. */
  | { kind: 'move'; text: string; bold: boolean; nodeId: string; span: TextSpan }
  /** The move a reading note is about: it could not be played. */
  | { kind: 'problem'; text: string; bold: boolean; note: number; span: TextSpan }
  /** Looks like a move, but reading stopped before it. */
  | { kind: 'unread'; text: string; bold: boolean; span: TextSpan }

/** Same as the backend's SAN pattern (notation/tokens.py), X being an unknown piece. */
const SAN =
  /(?<![\w-])(?:O-O-O|O-O|[KQRBNX][a-h]?[1-8]?x?[a-h][1-8]|[a-h](?:x[a-h])?[1-8](?:=?[QRBNX])?)[+#]?(?![\w])/g

/** Notes that point at a move printed in the text. */
export const problemNotes = (lesson: Lesson): { note: ReadingNote; index: number }[] =>
  (lesson.readingNotes ?? [])
    .map((note, index) => ({ note, index }))
    .filter(({ note }) => note.kind !== 'noMainLine')

/** The page text in pieces, paragraph by paragraph. */
export function pieces(lesson: Lesson): Piece[][] {
  const reading = lesson.reading
  if (!reading) return []
  type Mark =
    | { kind: 'move'; nodeId: string; span: TextSpan }
    | { kind: 'problem'; note: number; span: TextSpan }
  const marks = new Map<string, Mark[]>()
  const add = (m: Mark) => {
    const key = `${m.span.paragraph}:${m.span.run}`
    marks.set(key, [...(marks.get(key) ?? []), m])
  }
  reading.moves.forEach((m) => add({ kind: 'move', nodeId: m.nodeId, span: m.span }))
  ;(lesson.readingNotes ?? []).forEach((n, i) => {
    if (n.span) add({ kind: 'problem', note: i, span: n.span })
  })
  // After a move that could not be read, the moves of its line are text: on the main line
  // (bold) to the end of the page, in a side line to the end of its paragraph.
  let mainStopped = false
  return reading.paragraphs.map((runs, p) => {
    let sideStopped = false
    return runs.flatMap((run, r) => {
      const out: Piece[] = []
      const here = (marks.get(`${p}:${r}`) ?? []).sort((a, b) => a.span.start - b.span.start)
      let at = 0
      const plain = (end: number) => {
        if (end <= at) return
        const text = run.text.slice(at, end)
        let last = 0
        if (run.bold ? mainStopped : sideStopped) {
          for (const m of text.matchAll(SAN)) {
            const start = at + m.index
            if (m.index > last)
              out.push({ kind: 'text', text: text.slice(last, m.index), bold: run.bold })
            out.push({
              kind: 'unread',
              text: m[0],
              bold: run.bold,
              span: { paragraph: p, run: r, start, end: start + m[0].length },
            })
            last = m.index + m[0].length
          }
        }
        if (last < text.length) out.push({ kind: 'text', text: text.slice(last), bold: run.bold })
        at = end
      }
      for (const m of here) {
        if (m.span.start < at) continue // overlapping marks: keep the first
        plain(m.span.start)
        const text = run.text.slice(m.span.start, m.span.end)
        if (m.kind === 'move')
          out.push({ kind: 'move', text, bold: run.bold, nodeId: m.nodeId, span: m.span })
        else {
          out.push({ kind: 'problem', text, bold: run.bold, note: m.note, span: m.span })
          if (run.bold) mainStopped = true
          else sideStopped = true
        }
        at = m.span.end
      }
      plain(run.text.length)
      return out
    })
  })
}

/** The text with `span` replaced by `text`. */
export function replaceSpan(reading: PageReading, span: TextSpan, text: string): TextRun[][] {
  return reading.paragraphs.map((runs, p) =>
    runs.map((run, r) =>
      p === span.paragraph && r === span.run
        ? { ...run, text: run.text.slice(0, span.start) + text + run.text.slice(span.end) }
        : run,
    ),
  )
}

/** A paragraph as editable text, bold as **…**. */
export const paragraphMarkdown = (runs: TextRun[]): string =>
  runs.map((r) => (r.bold && r.text.trim() ? `**${r.text}**` : r.text)).join('')

/** Text with **bold** back into runs. */
export function markdownRuns(text: string): TextRun[] {
  const out: TextRun[] = []
  text.split('**').forEach((part, i) => {
    if (part) out.push({ text: part, bold: i % 2 === 1 })
  })
  return out
}

/** The text with paragraph `p` replaced (an empty text removes it). */
export function replaceParagraph(reading: PageReading, p: number, text: string): TextRun[][] {
  return reading.paragraphs
    .map((runs, i) => (i === p ? markdownRuns(text.replace(/\n{2,}/g, '\n')) : runs))
    .filter((runs) => runs.length > 0)
}

/**
 * The lesson with paragraph `p` of its page text replaced by the user's `text` (markdown, an
 * empty text removes it), before its moves are checked again: what is saved first, so the
 * edit is kept even if the check fails. Marks inside that paragraph are dropped (they point
 * at the old text) and marks after a removed paragraph move up one.
 */
export function withEditedParagraph(lesson: Lesson, p: number, text: string): Lesson {
  const reading = lesson.reading
  if (!reading) return lesson
  const runs = markdownRuns(text.replace(/\n{2,}/g, '\n'))
  const removed = runs.length === 0
  const moveSpan = (span: TextSpan): TextSpan | null =>
    span.paragraph === p
      ? null
      : removed && span.paragraph > p
        ? { ...span, paragraph: span.paragraph - 1 }
        : span
  return {
    ...lesson,
    reading: {
      paragraphs: replaceParagraph(reading, p, text),
      moves: reading.moves.flatMap((m) => {
        const span = moveSpan(m.span)
        return span ? [{ ...m, span }] : []
      }),
    },
    readingNotes: (lesson.readingNotes ?? []).map((n) => ({
      ...n,
      span: n.span ? moveSpan(n.span) : n.span,
    })),
  }
}

/** A typed move ("Nf3", "♘f3", "g1f3", "12...Nf3") as SAN from `fen`, or null if not legal. */
export function legalTyped(fen: string, typed: string): string | null {
  const FIGURINES: Record<string, string> = {
    '♔': 'K', '♕': 'Q', '♖': 'R', '♗': 'B', '♘': 'N', '♙': '',
    '♚': 'K', '♛': 'Q', '♜': 'R', '♝': 'B', '♞': 'N', '♟': '',
  } // prettier-ignore
  const t = typed
    .trim()
    .replace(/[♔-♟]/g, (g) => FIGURINES[g] ?? g)
    .replace(/^\d+\s*\.+\s*/, '')
    .replace(/[!?]+$/, '')
    .replace(/^0-0-0/, 'O-O-O')
    .replace(/^0-0/, 'O-O')
  if (!t) return null
  if (/^[a-h][1-8][a-h][1-8][qrbn]?$/i.test(t)) return playUci(fen, t.toLowerCase())?.san ?? null
  return playSan(fen, t)?.san ?? playSan(fen, t.charAt(0).toUpperCase() + t.slice(1))?.san ?? null
}

/**
 * Legal moves that look most like the misread `text`: same square first, then the same
 * piece, then the same file. For the "Did you mean" chips.
 */
export function likelyMoves(fen: string, text: string, max = 4): string[] {
  let legal: { san: string; to: string; piece: string }[]
  try {
    legal = new Chess(fen)
      .moves({ verbose: true })
      .map((m) => ({ san: m.san, to: m.to, piece: m.piece.toUpperCase() }))
  } catch {
    return []
  }
  const square = /([a-h][1-8])(?:=?[QRBNX])?[+#]?$/.exec(text)?.[1]
  const piece = /^[KQRBN]/.exec(text)?.[0] ?? (/^[a-h]/.test(text) ? 'P' : null)
  const file = square?.[0]
  const score = (m: (typeof legal)[number]) =>
    (square && m.to === square ? 4 : 0) +
    (piece && m.piece === piece ? 2 : 0) +
    (file && m.to[0] === file ? 1 : 0) +
    // A piece was printed: another piece is a likelier misread than a pawn.
    (piece && piece !== 'P' && m.piece !== 'P' ? 0.5 : 0)
  return legal
    .map((m) => ({ m, s: score(m) }))
    .filter((x) => x.s >= 2)
    .sort((a, b) => b.s - a.s)
    .slice(0, max)
    .map((x) => x.m.san)
}

export const isSquare = (s: string): s is Square => /^[a-h][1-8]$/.test(s)

/** Moves in a tree, for "N more moves read". */
export function countMoves(lesson: Lesson): number {
  const visit = (n: Lesson['root']): number => n.children.reduce((s, c) => s + 1 + visit(c), 0)
  return visit(lesson.root)
}

/** The lesson read again, keeping what belongs to the saved lesson (id, title, group, book). */
export function mergeReread(before: Lesson, reread: Lesson): Lesson {
  return {
    ...reread,
    id: before.id,
    groupId: before.groupId,
    title: before.title,
    createdAt: before.createdAt,
    source: { ...reread.source, book: before.source.book },
  }
}

/** The start position with `side` to move, or null when that isn't legal (the other king
 * would be in check). */
export function withTurn(fen: string, side: Side): string | null {
  const position = parseFen(fen)
  if (!position) return null
  const next = { ...position, turn: side }
  return isLegal(next) ? buildFen(next) : null
}

/** Whether a new reading of the page is worse than the lesson as it is now: it found no main
 * line, or it leaves more to check, or as much with fewer moves. */
export function worseReading(next: Lesson, now: Lesson): boolean {
  const lost = (l: Lesson) => (l.readingNotes ?? []).some((n) => n.kind === 'noMainLine')
  if (lost(next) !== lost(now)) return lost(next)
  const left = problemNotes(next).length - problemNotes(now).length
  return left > 0 || (left === 0 && countMoves(next) < countMoves(now))
}
