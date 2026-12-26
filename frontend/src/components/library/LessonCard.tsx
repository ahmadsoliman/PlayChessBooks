// SPDX-License-Identifier: GPL-3.0-or-later
import { useState } from 'react'
import { copyText } from '../../lib/clipboard'
import { deleteLesson, moveLesson, renameLesson } from '../../lib/library'
import { lessonToPgn } from '../../lib/pgn'
import { lichessUrl } from '../../lib/export'
import type { Group, Lesson } from '../../types/lesson'
import { ICON_BUTTON, PencilIcon, TrashIcon } from '../icons'
import { MiniBoard } from '../MiniBoard'
import { Link } from '../TopBar'
import { markFinished, markNotDone, type LessonProgress } from '../../lib/progress'
import { ProgressPill } from './Progress'

export function LessonCard({
  lesson,
  groups,
  progress,
  onChange,
}: {
  lesson: Lesson
  groups: Group[]
  progress?: LessonProgress
  onChange: () => Promise<void>
}) {
  const [renaming, setRenaming] = useState(false)
  const [title, setTitle] = useState(lesson.title)
  const [confirm, setConfirm] = useState(false)
  const [copied, setCopied] = useState(false)
  const done = progress?.status === 'finished'
  const toMove = lesson.startFen.split(' ')[1] === 'w' ? 'White to move' : 'Black to move'
  return (
    <li
      draggable
      onDragStart={(e) => e.dataTransfer.setData('text/lesson-id', lesson.id)}
      className="group flex flex-col overflow-hidden rounded-xl border border-line bg-surface p-1.5 transition-[border-color,box-shadow] duration-200 hover:border-line-strong hover:shadow-lift"
      aria-label={lesson.title}
    >
      <Link to={`/lesson/${lesson.id}`} className="block overflow-hidden rounded-lg">
        <MiniBoard fen={lesson.startFen} />
      </Link>
      <div className="flex flex-1 flex-col gap-1 px-1.5 pt-2 pb-0.5 text-sm">
        {renaming ? (
          <form
            className="flex gap-1"
            onSubmit={async (e) => {
              e.preventDefault()
              if (title.trim()) await renameLesson(lesson.id, title)
              setRenaming(false)
              await onChange()
            }}
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                setTitle(lesson.title)
                setRenaming(false)
              }
            }}
          >
            <input
              autoFocus
              aria-label="Lesson title"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              className="min-w-0 flex-1 rounded border border-line px-1"
            />
            <button className="rounded border border-line px-2">Save</button>
          </form>
        ) : (
          <div className="flex items-start gap-1">
            <Link
              to={`/lesson/${lesson.id}`}
              className="min-w-0 flex-1 pt-1 font-book leading-snug font-semibold hover:underline"
            >
              {lesson.title}
            </Link>
            <div className="-mr-1 flex shrink-0 items-center" data-testid="lesson-actions">
              <button
                className={ICON_BUTTON}
                title="Rename lesson"
                aria-label={`Rename ${lesson.title}`}
                onClick={() => setRenaming(true)}
              >
                <PencilIcon />
              </button>
              <button
                className={`${ICON_BUTTON} hover:text-red-700`}
                title="Delete lesson"
                aria-label={`Delete ${lesson.title}`}
                onClick={() => setConfirm(true)}
              >
                <TrashIcon />
              </button>
            </div>
          </div>
        )}
        {confirm && (
          <div className="flex items-center gap-2" role="alert">
            <span className="text-red-800">Delete this lesson?</span>
            <button
              autoFocus
              className="rounded-full bg-red-700 px-2.5 py-0.5 text-xs font-semibold text-surface"
              onClick={async () => {
                await deleteLesson(lesson.id)
                await onChange()
              }}
            >
              Delete
            </button>
            <button className="text-xs text-ink-soft underline" onClick={() => setConfirm(false)}>
              Cancel
            </button>
          </div>
        )}
        <span className="flex flex-wrap items-center gap-x-1.5 gap-y-1 text-ink-faint">
          <ProgressPill progress={progress} />
          <span>
            {toMove} · {new Date(lesson.createdAt).toLocaleDateString()}
          </span>
        </span>
        <details className="mt-auto">
          <summary className="cursor-pointer py-1 text-ink-soft">More</summary>
          <div className="flex flex-col items-start gap-1.5 pt-1">
            <label className="flex items-center gap-1">
              Move to
              <select
                aria-label="Move to group"
                value={lesson.groupId ?? ''}
                onChange={async (e) => {
                  await moveLesson(lesson.id, e.target.value || null)
                  await onChange()
                }}
                className="max-w-32 rounded border border-line bg-surface px-1 py-1"
              >
                <option value="">No group</option>
                {groups.map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.name}
                  </option>
                ))}
              </select>
            </label>
            <button
              className="underline"
              onClick={async () => {
                await (done ? markNotDone(lesson.id) : markFinished(lesson.id, null))
                await onChange()
              }}
            >
              {done ? 'Mark as not done' : 'Mark as done'}
            </button>
            <button
              className="underline"
              onClick={async () => setCopied(await copyText(lessonToPgn(lesson)))}
            >
              {copied ? 'PGN copied' : 'Copy PGN'}
            </button>
            <a
              className="underline"
              href={lichessUrl(lesson)}
              target="_blank"
              rel="noopener noreferrer"
            >
              Open in Lichess
            </a>
          </div>
        </details>
      </div>
    </li>
  )
}
