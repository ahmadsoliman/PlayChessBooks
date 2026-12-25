// SPDX-License-Identifier: GPL-3.0-or-later
import { useState } from 'react'
import { lessonBack, lessonPath } from '../lib/lessonPath'
import { noteHelp, noteTitle, readingNotes } from '../lib/readingNotes'
import { useLesson } from '../store/lessonStore'
import { startFix } from '../store/fixes'
import { Link } from './TopBar'

/** Tells the user which parts of the page were not read as moves, and where they are. */
export function ReadingNotes() {
  const lesson = useLesson((s) => s.lesson)!
  const goTo = useLesson((s) => s.goTo)
  const [open, setOpen] = useState(false)
  const notes = readingNotes(lesson)
  if (!notes.length) return null
  const summary =
    notes.length === 1 && notes[0].kind === 'noMainLine'
      ? noteTitle(notes[0])
      : notes.length === 1
        ? 'One part of this page wasn’t read as moves'
        : `${notes.length} parts of this page weren’t read as moves`
  return (
    <div
      className="mx-3 mt-2 rounded-xl border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-950"
      data-testid="reading-notes"
    >
      <div className="flex items-center gap-2">
        <span aria-hidden="true" className="font-bold text-amber-700">
          !
        </span>
        <p className="min-w-0 flex-1 font-medium">{summary}</p>
        {lesson.reading && (
          <Link
            to={lessonPath(lesson.id, { review: true, back: lessonBack() })}
            className="shrink-0 rounded-full border border-amber-300 bg-surface px-2.5 py-0.5 font-semibold hover:bg-hover"
          >
            Check the moves
          </Link>
        )}
        <button
          className="shrink-0 rounded-full px-2 py-0.5 font-medium underline-offset-2 hover:underline"
          aria-expanded={open}
          onClick={() => setOpen((v) => !v)}
        >
          {open ? 'Hide' : 'Details'}
        </button>
      </div>
      {open && (
        <ul className="mt-2 space-y-2">
          {notes.map((n, i) => (
            <li key={i}>
              <div className="flex items-start gap-2">
                <div className="min-w-0 flex-1">
                  <p className="font-semibold">{noteTitle(n)}</p>
                  <p className="text-amber-900">{noteHelp(n)}</p>
                  {n.sentence && (
                    <p className="mt-0.5 font-book text-amber-900 italic">“{n.sentence}”</p>
                  )}
                </div>
                {n.kind === 'illegalMove' && (
                  <button
                    className="shrink-0 rounded-full border border-amber-300 bg-surface px-2.5 py-0.5 font-medium hover:bg-hover"
                    onClick={() => startFix({ kind: 'add', parentId: n.nodeId, note: i })}
                  >
                    Add the move
                  </button>
                )}
                {n.kind !== 'noMainLine' && (
                  <button
                    className="shrink-0 rounded-full border border-amber-300 bg-surface px-2.5 py-0.5 font-medium hover:bg-hover"
                    onClick={() => goTo(n.nodeId)}
                  >
                    Show
                  </button>
                )}
              </div>
            </li>
          ))}
          <li className="text-amber-900">
            Check these against the book. Everything else on the page was read.
          </li>
        </ul>
      )}
    </div>
  )
}
