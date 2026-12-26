// SPDX-License-Identifier: GPL-3.0-or-later
import { lessonPath } from './lessonPath'
import { boardOnlyLesson } from './library'
import { navigate } from './router'
import type { LoadedPgn } from './pgnRead'
import { setUnsaved, UNSAVED_ID } from './unsaved'

/** Open a position (not saved) in Explore or Play vs computer. */
export function openPosition(
  fen: string,
  mode: 'explore' | 'play',
  { title = 'Your position', backTo }: { title?: string; backTo?: string } = {},
) {
  setUnsaved(boardOnlyLesson(fen, title))
  navigate(lessonPath(UNSAVED_ID, { mode, back: backTo }))
}

/** Open a loaded PGN (not saved) at its last move, with all its moves on the board's tree. */
export function openPgn(pgn: LoadedPgn, mode: 'explore' | 'play') {
  setUnsaved(pgn.lesson)
  navigate(lessonPath(UNSAVED_ID, { mode, node: pgn.end.id }))
}
