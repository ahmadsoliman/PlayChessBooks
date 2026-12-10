// SPDX-License-Identifier: GPL-3.0-or-later
import { boardOnlyLesson } from './library'
import { navigate } from './router'
import { setUnsaved, UNSAVED_ID } from './unsaved'

/** A "back" link target that is safe to put in the URL: a path in this app. */
export function safeBack(back: string | null | undefined): string | null {
  return back && back.startsWith('/') && !back.startsWith('//') ? back : null
}

/** Open a position (not saved) in Explore or Play vs computer. */
export function openPosition(
  fen: string,
  mode: 'explore' | 'play',
  { title = 'Your position', backTo }: { title?: string; backTo?: string } = {},
) {
  setUnsaved(boardOnlyLesson(fen, title))
  const back = safeBack(backTo)
  navigate(`/lesson/${UNSAVED_ID}?mode=${mode}${back ? `&back=${encodeURIComponent(back)}` : ''}`)
}
