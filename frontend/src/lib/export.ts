// SPDX-License-Identifier: GPL-3.0-or-later
// Exporting lessons: a group or book as one PGN file, and a lesson on Lichess's analysis board.
import type { Lesson, MoveNode } from '../types/lesson'
import { readingOrder } from './nextLesson'
import { lessonToPgn } from './pgn'

/** The lesson without the author's text: what may leave the app in a link. */
export function movesOnly(lesson: Lesson): Lesson {
  const strip = (n: MoveNode): MoveNode => ({
    ...n,
    preComment: [],
    comment: [],
    annotations: [],
    children: n.children.map(strip),
  })
  return { ...lesson, intro: [], root: strip(lesson.root) }
}

/**
 * Lichess's analysis board with the lesson's moves and variations (its /analysis/pgn/ address
 * reads a PGN, FEN tag included). Moves only: the link goes to Lichess, and book text is
 * copyrighted.
 */
export function lichessUrl(lesson: Lesson): string {
  return `https://lichess.org/analysis/pgn/${encodeURIComponent(lessonToPgn(movesOnly(lesson)))}`
}

/** Every lesson of a group or book in one PGN file, in reading order, with the author's text. */
export function groupPgn(lessons: Lesson[]): string {
  return readingOrder(lessons).map(lessonToPgn).join('\n')
}

/** A file name from a group's name. */
export function pgnFileName(name: string): string {
  const base = name
    .normalize('NFKD')
    .replace(/[^\w\s-]/g, '')
    .trim()
    .replace(/\s+/g, '-')
    .toLowerCase()
  return `${base || 'lessons'}.pgn`
}
