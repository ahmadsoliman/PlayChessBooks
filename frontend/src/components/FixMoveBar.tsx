// SPDX-License-Identifier: GPL-3.0-or-later
import { useState } from 'react'
import { moveLabel } from '../lib/display'
import { typedMove } from '../lib/fixMove'
import { node, parentOf } from '../lib/tree'
import { applyFix, undo, useFixes } from '../store/fixes'
import { useLesson } from '../store/lessonStore'

/** The bar under the board while fixing a move, and the "Fixed … Undo" line after. */
export function FixMoveBar() {
  const edit = useLesson((s) => s.edit)
  const tree = useLesson((s) => s.tree)
  const currentId = useLesson((s) => s.currentId)
  const { done, problem } = useFixes()
  const [typed, setTyped] = useState('')
  if (!tree) return null

  if (!edit) {
    if (!done) return null
    return (
      <div
        role="status"
        data-testid="fix-done"
        className="mt-2 flex flex-wrap items-center gap-2 rounded-xl border border-green-300 bg-green-50 px-3 py-2 text-sm"
      >
        <span className="min-w-0 flex-1">{problem ?? done.text}</span>
        <button
          onClick={() => void undo()}
          className="rounded-full border border-line bg-surface px-2.5 py-0.5 font-medium hover:bg-hover"
        >
          Undo
        </button>
        <button
          onClick={() => useFixes.setState({ done: null, problem: null })}
          aria-label="Close"
          className="rounded-full px-2 py-0.5 text-ink-soft hover:bg-hover"
        >
          ✕
        </button>
      </div>
    )
  }

  const target = edit.kind === 'replace' ? tree.byId.get(edit.nodeId) : null
  const after = edit.kind === 'add' ? tree.byId.get(edit.parentId) : parentOf(tree, edit.nodeId)
  const fen = node(tree, currentId).fenAfter
  const submit = () => {
    const uci = typedMove(fen, typed)
    if (!uci) {
      useFixes.setState({ problem: `“${typed.trim()}” isn't a legal move here.` })
      return
    }
    setTyped('')
    void applyFix(uci)
  }
  return (
    <div
      role="group"
      aria-label={edit.kind === 'replace' ? 'Fix a move' : 'Add a move'}
      data-testid="fix-bar"
      className="mt-2 rounded-xl border border-violet-300 bg-violet-50 px-3 py-2 text-sm"
    >
      <p>
        {target ? (
          <>
            <strong>Fix {moveLabel(tree, target, true)}:</strong> play the right move on the board,
            or type it.
          </>
        ) : (
          <>
            <strong>
              Add the move
              {after && after !== tree.root ? ` after ${moveLabel(tree, after, true)}` : ''}:
            </strong>{' '}
            play it on the board, or type it.
            {done && <span className="text-ink-soft"> {done.text}</span>}
          </>
        )}
      </p>
      {problem && (
        <p className="mt-1 text-red-800" role="alert">
          {problem}
        </p>
      )}
      <form
        className="mt-2 flex flex-wrap items-center gap-2"
        onSubmit={(e) => {
          e.preventDefault()
          submit()
        }}
      >
        <input
          value={typed}
          onChange={(e) => setTyped(e.target.value)}
          aria-label="Move"
          placeholder="e.g. Kg6"
          autoComplete="off"
          className="w-28 rounded-full border border-line bg-surface px-3 py-1"
        />
        <button className="rounded-full bg-primary px-3 py-1 font-semibold text-on-primary hover:bg-primary-hover">
          {edit.kind === 'replace' ? 'Fix' : 'Add'}
        </button>
        <button
          type="button"
          onClick={() => {
            useLesson.getState().cancelEdit()
            useFixes.setState({ problem: null })
          }}
          className="rounded-full border border-line bg-surface px-3 py-1 font-medium hover:bg-hover"
        >
          {edit.kind === 'add' && done ? 'Done' : 'Cancel'}
        </button>
      </form>
    </div>
  )
}
