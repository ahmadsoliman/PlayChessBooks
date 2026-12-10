// SPDX-License-Identifier: GPL-3.0-or-later
import { useState } from 'react'
import { copyText } from '../../lib/clipboard'
import { deleteLesson, moveLesson, renameLesson } from '../../lib/library'
import { lessonToPgn } from '../../lib/pgn'
import type { Group, Lesson } from '../../types/lesson'
import { MiniBoard } from '../MiniBoard'
import { Link } from '../TopBar'

export function LessonCard({
  lesson,
  groups,
  onChange,
}: {
  lesson: Lesson
  groups: Group[]
  onChange: () => Promise<void>
}) {
  const [renaming, setRenaming] = useState(false)
  const [title, setTitle] = useState(lesson.title)
  const [confirm, setConfirm] = useState(false)
  const [copied, setCopied] = useState(false)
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
          <Link
            to={`/lesson/${lesson.id}`}
            className="font-book leading-snug font-semibold hover:underline"
          >
            {lesson.title}
          </Link>
        )}
        <span className="text-ink-faint">
          {toMove} · {new Date(lesson.createdAt).toLocaleDateString()}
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
              onClick={async () => setCopied(await copyText(lessonToPgn(lesson)))}
            >
              {copied ? 'PGN copied' : 'Copy PGN'}
            </button>
            <button className="underline" onClick={() => setRenaming(true)}>
              Rename
            </button>
            <button
              className="text-red-700 underline"
              onClick={async () => {
                if (!confirm) return setConfirm(true)
                await deleteLesson(lesson.id)
                await onChange()
              }}
            >
              {confirm ? 'Really delete?' : 'Delete'}
            </button>
          </div>
        </details>
      </div>
    </li>
  )
}
