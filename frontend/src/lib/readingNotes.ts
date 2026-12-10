// SPDX-License-Identifier: GPL-3.0-or-later
import type { Lesson, ReadingNote } from '../types/lesson'

/** What the reader could not turn into moves. Lessons saved before notes existed have none. */
export function readingNotes(lesson: Lesson): ReadingNote[] {
  return lesson.readingNotes ?? []
}

/** Node ids where reading stopped, for a marker next to the move. */
export function noteNodeIds(lesson: Lesson): Set<string> {
  return new Set(readingNotes(lesson).map((n) => n.nodeId))
}

export function noteTitle(note: ReadingNote): string {
  switch (note.kind) {
    case 'illegalMove':
      return note.move ? `Couldn't play ${note.move}` : "Couldn't play a move"
    case 'unanchoredLine':
      return note.move ? `Couldn't place the line starting ${note.move}` : "Couldn't place a line"
    case 'noMainLine':
      return 'No moves were found on this page'
  }
}

export function noteHelp(note: ReadingNote): string {
  switch (note.kind) {
    case 'illegalMove':
      return 'That move is not legal here, so the line stops. The rest of the text is kept after the last move.'
    case 'unanchoredLine':
      return 'It does not fit any move in the game, so it is kept as text.'
    case 'noMainLine':
      return 'The text is kept with the position, so you can still read it and explore.'
  }
}
