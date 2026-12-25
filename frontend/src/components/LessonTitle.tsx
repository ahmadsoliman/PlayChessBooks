// SPDX-License-Identifier: GPL-3.0-or-later
import { useRef, useState } from 'react'
import { isMemoryLesson } from '../lib/unsaved'
import { useLesson } from '../store/lessonStore'
import { renameOpenLesson } from '../store/rename'

const TEXT = 'font-book text-base font-semibold tracking-tight lg:text-lg'

/**
 * The lesson's name in its header. A click edits it: Enter or a click elsewhere saves, Escape
 * keeps the old name. Lessons that aren't in the library (the sample, famous games, an unsaved
 * position, a share link) have no saved name to change.
 */
export function LessonTitle() {
  const lesson = useLesson((s) => s.lesson)!
  const [draft, setDraft] = useState<string | null>(null)
  const [failed, setFailed] = useState(false)
  // Enter closes the field, which can blur it too: only the first of the two counts.
  const open = useRef(false)

  const close = (save: boolean) => {
    if (!open.current) return
    open.current = false
    setDraft(null)
    if (save && draft !== null) void renameOpenLesson(draft).then((ok) => setFailed(!ok))
  }

  if (isMemoryLesson(lesson.id))
    return <h1 className={`min-w-0 truncate ${TEXT}`}>{lesson.title}</h1>
  if (draft !== null)
    return (
      <form
        className="min-w-0 flex-1 sm:w-64 sm:flex-none"
        onSubmit={(e) => {
          e.preventDefault()
          close(true)
        }}
      >
        <input
          autoFocus
          aria-label="Lesson title"
          enterKeyHint="done"
          value={draft}
          onFocus={(e) => e.target.select()}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={() => close(true)}
          onKeyDown={(e) => {
            if (e.key === 'Escape') close(false)
          }}
          className={`w-full rounded-md border border-line-strong bg-surface px-1.5 py-0.5 ${TEXT}`}
        />
      </form>
    )
  return (
    <>
      <h1 className={`min-w-0 ${TEXT}`}>
        <button
          type="button"
          title="Rename lesson"
          onClick={() => {
            open.current = true
            setFailed(false)
            setDraft(lesson.title)
          }}
          className="block max-w-full cursor-text truncate rounded-md px-1.5 py-1 text-left hover:bg-hover"
        >
          {lesson.title}
        </button>
      </h1>
      {failed && (
        <span role="alert" className="shrink-0 text-xs text-red-700">
          Not renamed. Try again.
        </span>
      )}
    </>
  )
}
