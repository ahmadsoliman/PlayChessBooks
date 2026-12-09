// SPDX-License-Identifier: GPL-3.0-or-later
import { useState } from 'react'
import { copyText } from '../lib/clipboard'
import { saveLesson } from '../lib/library'
import { lessonToPgn } from '../lib/pgn'
import { navigate } from '../lib/router'
import { SAMPLE_ID, UNSAVED_ID } from '../lib/unsaved'
import { currentFen, useLesson } from '../store/lessonStore'

/** Library link, Copy PGN, and "Save to library" for lessons opened from memory. */
export function LessonMenu() {
  const lesson = useLesson((s) => s.lesson)!
  const [copied, setCopied] = useState(false)
  const inMemory = lesson.id === SAMPLE_ID || lesson.id === UNSAVED_ID
  return (
    <details className="relative text-sm">
      <summary
        aria-label="Lesson menu"
        className="cursor-pointer list-none rounded-md px-2 py-1.5 text-lg leading-none hover:bg-stone-200"
      >
        ⋯
      </summary>
      <div className="absolute left-0 z-20 mt-1 flex w-52 flex-col items-stretch rounded-md border border-stone-300 bg-white p-1 shadow-lg">
        <button
          className="rounded-md px-2 py-1.5 text-left hover:bg-stone-200"
          onClick={async () => setCopied(await copyText(lessonToPgn(lesson)))}
        >
          {copied ? 'PGN copied' : 'Copy PGN'}
        </button>
        <button
          className="flex flex-col rounded-md px-2 py-1.5 text-left leading-tight hover:bg-stone-200"
          onClick={() =>
            navigate(`/board?fen=${encodeURIComponent(currentFen(useLesson.getState()))}`)
          }
        >
          Edit this position
          <span className="text-xs text-stone-500">or upload a board image</span>
        </button>
        {inMemory && (
          <button
            className="rounded-md px-2 py-1.5 text-left hover:bg-stone-200"
            onClick={async () => {
              const saved = await saveLesson({ ...lesson, id: crypto.randomUUID() })
              navigate(`/lesson/${saved.id}`, true)
            }}
          >
            Save to library
          </button>
        )}
      </div>
    </details>
  )
}
