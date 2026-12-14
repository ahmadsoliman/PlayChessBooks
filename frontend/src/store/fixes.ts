// SPDX-License-Identifier: GPL-3.0-or-later
// Fixing a lesson's moves from the lesson screen (components/FixMoveBar.tsx): apply the move
// played or typed, save the lesson, and keep the lesson before it for Undo.
import { create } from 'zustand'
import { moveLabel } from '../lib/display'
import { addMove, replaceMove, type FixProblem } from '../lib/fixMove'
import { saveLesson } from '../lib/library'
import { SHARED_ID } from '../lib/share'
import { node } from '../lib/tree'
import { SAMPLE_ID, UNSAVED_ID } from '../lib/unsaved'
import type { Lesson } from '../types/lesson'
import { useLesson, type MoveEdit } from './lessonStore'

const IN_MEMORY = new Set([SAMPLE_ID, UNSAVED_ID, SHARED_ID])

/** The last fix, so it can be undone, and what to say about it. */
export const useFixes = create<{
  done: { before: Lesson; text: string } | null
  problem: string | null
}>()(() => ({ done: null, problem: null }))

const PROBLEMS: Record<FixProblem, string> = {
  illegal: 'That move is not legal here.',
  same: 'That is the move already there.',
  sibling: 'That move is already in the lesson here, as another line.',
}

async function save(lesson: Lesson) {
  if (!IN_MEMORY.has(lesson.id)) await saveLesson(lesson)
}

/** The move played on the board (or typed) while fixing: fix the lesson with it. */
export async function applyFix(uci: string) {
  const s = useLesson.getState()
  const edit = s.edit
  const before = s.lesson
  if (!edit || !before || !s.tree) return
  const r =
    edit.kind === 'replace'
      ? replaceMove(before, edit.nodeId, uci)
      : addMove(before, edit.parentId, uci, edit.note)
  if (typeof r === 'string') {
    useFixes.setState({ problem: PROBLEMS[r] })
    // Put the piece back on the board.
    useLesson.setState({ guessMisses: s.guessMisses + 1 })
    return
  }
  s.replaceLesson(r.lesson, r.nodeId)
  const t = useLesson.getState().tree!
  const label = moveLabel(t, node(t, r.nodeId), true)
  const text =
    edit.kind === 'replace'
      ? `Fixed: ${label}.` +
        (r.dropped
          ? ` ${r.dropped} later move${r.dropped === 1 ? '' : 's'} no longer fit${r.dropped === 1 ? 's' : ''} and ${r.dropped === 1 ? 'was' : 'were'} removed.`
          : '')
      : `Added ${label}.`
  // Adding goes on from the new move, for a line that stopped early; a fix is done.
  if (edit.kind === 'add') s.startEdit({ kind: 'add', parentId: r.nodeId })
  else s.cancelEdit()
  useFixes.setState({ done: { before, text }, problem: null })
  try {
    await save(r.lesson)
  } catch {
    useFixes.setState({ problem: 'The fix could not be saved. Check your connection.' })
  }
}

export async function undo() {
  const { done } = useFixes.getState()
  if (!done) return
  const s = useLesson.getState()
  s.cancelEdit()
  s.replaceLesson(done.before, s.currentId)
  useFixes.setState({ done: null, problem: null })
  await save(done.before).catch(() =>
    useFixes.setState({ problem: 'The undo could not be saved. Check your connection.' }),
  )
}

/** Start fixing: clears the last fix's message. */
export function startFix(edit: MoveEdit) {
  useFixes.setState({ done: null, problem: null })
  useLesson.getState().startEdit(edit)
}
