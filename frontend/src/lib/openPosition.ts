// SPDX-License-Identifier: GPL-3.0-or-later
import { lessonPath } from './lessonPath'
import { boardOnlyLesson } from './library'
import { navigate } from './router'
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
