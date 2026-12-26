// SPDX-License-Identifier: GPL-3.0-or-later
import type { Lesson } from '../types/lesson'
import { UNSAVED_ID } from './unsaved'

/**
 * A lesson with nothing from a book: no moves and no text, only a start position
 * (a board from the editor or a photo). It has no Study mode and no book moves.
 */
export function isPositionOnly(lesson: Lesson): boolean {
  const r = lesson.root
  return !r.children.length && !lesson.intro.length && !r.comment.length && !r.preComment.length
}

/** Moves loaded from a PGN in the board editor, not saved yet: a game, not a book's lesson. */
export function isLoadedPgn(lesson: Lesson): boolean {
  return lesson.id === UNSAVED_ID && !isPositionOnly(lesson)
}
