// SPDX-License-Identifier: GPL-3.0-or-later
import { useMemo, useState } from 'react'
import { useGameEnd } from '../../hooks/useGameEnd'
import { copyText } from '../../lib/clipboard'
import { isUserNode } from '../../lib/exploreTree'
import { lessonToPgn } from '../../lib/pgn'
import { isLoadedPgn, isPositionOnly } from '../../lib/positionOnly'
import { endOfLine, node, pathTo } from '../../lib/tree'
import { currentFen, useLesson } from '../../store/lessonStore'
import type { MoveNode } from '../../types/lesson'
import { MoveChip } from '../study/BookText'
import { GameEndNotice } from '../GameEndNotice'
import { HideSideLines } from '../StudyToolbar'
import { MoveTree } from './MoveTree'

const SMALL =
  'rounded-full border border-line bg-surface px-3 py-1 text-sm font-medium hover:border-line-strong hover:bg-hover disabled:opacity-40'

/** Free play from any position (PRD §9, Explore), keeping every line you try (§25.4). */
export function ExplorePanel() {
  const tree = useLesson((s) => s.tree)!
  const lesson = useLesson((s) => s.lesson)!
  const currentId = useLesson((s) => s.currentId)
  const hasMoves = useLesson((s) => s.userMoves.length > 0)
  const { goTo, deleteLine, clearUserMoves } = useLesson.getState()
  const bookTree = useLesson((s) => s.bookTree)!
  const hasSideLines = useMemo(
    () => [...bookTree.byId.values()].some((n) => n.children.length > 1),
    [bookTree],
  )
  const positionOnly = isPositionOnly(lesson)
  const loaded = isLoadedPgn(lesson)
  const result = useGameEnd()
  const fen = useLesson(currentFen)
  const [copied, setCopied] = useState(false)

  // The line of yours the board is on: from the book move it left, to its last move.
  const cur = node(tree, currentId)
  const path = isUserNode(cur) ? pathTo(tree, endOfLine(tree, cur.id).id) : []
  const firstMine = path.findIndex(isUserNode)
  const line: MoveNode[] = firstMine >= 0 ? path.slice(firstMine) : []
  const splitId = firstMine > 0 ? path[firstMine - 1].id : tree.root.id

  const copyPgn = async () => {
    setCopied(await copyText(lessonToPgn({ ...lesson, root: tree.root })))
    setTimeout(() => setCopied(false), 1500)
  }

  return (
    <div className="h-full overflow-y-auto p-4">
      <p className="mb-3 text-sm text-ink-soft">
        {positionOnly
          ? 'Move any piece to try your own ideas from this position. Every line you play is kept below.'
          : 'Move any piece to try your own ideas. Your moves are added to the moves below in violet, and every line is kept.'}
      </p>
      {line.length > 0 && (
        <div
          className="mb-4 rounded-xl border border-violet-300 bg-violet-50 p-3"
          data-testid="your-line"
        >
          <div className="mb-1 text-xs font-semibold text-violet-700">Your line</div>
          <p className="leading-loose text-violet-900">
            {line.map((n, i) => (
              <MoveChip key={n.id} n={n} forceNumber={i === 0} />
            ))}
          </p>
          <div className="mt-2 flex flex-wrap gap-2">
            <button
              onClick={() => goTo(splitId)}
              className="rounded-full bg-primary px-2.5 py-1 text-sm font-semibold text-on-primary hover:bg-primary-hover"
            >
              {positionOnly && splitId === tree.root.id
                ? 'Back to the start'
                : loaded
                  ? 'Back to the game'
                  : 'Back to book moves'}
            </button>
            <button onClick={() => deleteLine(line[0].id)} className={SMALL}>
              Delete this line
            </button>
          </div>
        </div>
      )}
      {tree.root.children.length > 0 ? (
        <>
          <div className="mb-1 flex flex-wrap items-baseline gap-x-4">
            <h2 className="font-book text-base font-semibold text-ink">
              {positionOnly
                ? 'Your moves'
                : `${loaded ? 'Game' : 'Book'} moves${hasMoves ? ' and yours' : ''}`}
            </h2>
            {hasSideLines && <HideSideLines className="ml-auto text-sm text-ink-soft" />}
          </div>
          <MoveTree />
        </>
      ) : (
        <p className="text-sm text-ink-faint" data-testid="no-moves-yet">
          Play a move on the board to start a line.
        </p>
      )}
      {tree.root.children.length > 0 && (
        <div className="mt-3 flex flex-wrap gap-2">
          <button onClick={() => void copyPgn()} className={SMALL} data-testid="explore-copy-pgn">
            {copied ? 'PGN copied' : 'Copy PGN'}
          </button>
          {hasMoves && (
            <button onClick={clearUserMoves} className={SMALL}>
              Clear my moves
            </button>
          )}
        </div>
      )}
      {/* The game's end comes after the moves that led to it. */}
      {result && (
        <div className="-mx-3 mt-3">
          <GameEndNotice result={result} fen={fen} />
        </div>
      )}
    </div>
  )
}
