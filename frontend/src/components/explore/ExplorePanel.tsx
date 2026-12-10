// SPDX-License-Identifier: GPL-3.0-or-later
import { turnOf } from '../../lib/position'
import { isPositionOnly } from '../../lib/positionOnly'
import { node } from '../../lib/tree'
import { useLesson } from '../../store/lessonStore'
import { MoveTree } from './MoveTree'

/** Free play from any position (PRD §9, Explore). */
export function ExplorePanel() {
  const tree = useLesson((s) => s.tree)!
  const currentId = useLesson((s) => s.currentId)
  const temp = useLesson((s) => s.temp)
  const clearTemp = useLesson((s) => s.clearTemp)
  const positionOnly = useLesson((s) => isPositionOnly(s.lesson!))
  const base = node(tree, temp?.baseId ?? currentId)
  return (
    <div className="h-full overflow-y-auto p-4">
      <p className="mb-3 text-sm text-ink-soft">
        {positionOnly
          ? 'Move any piece to try your own ideas from this position. Your moves are not saved.'
          : 'Move any piece to try your own ideas. Moves that leave the book appear in purple and are not saved.'}
      </p>
      {temp && (
        <div
          className="mb-4 rounded-xl border border-violet-300 bg-violet-50 p-3"
          data-testid="your-line"
        >
          <div className="mb-1 text-xs font-semibold text-violet-700">Your line</div>
          <p className="text-violet-900">
            {temp.moves.map((m, i) => {
              const fenBefore = i === 0 ? base.fenAfter : temp.moves[i - 1].fen
              const white = turnOf(fenBefore) === 'white'
              const num = Number(fenBefore.split(' ')[5])
              return (
                <span key={i} className="mr-1">
                  {white ? `${num}. ` : i === 0 ? `${num}... ` : ''}
                  {m.san}
                </span>
              )
            })}
          </p>
          <button
            onClick={clearTemp}
            className="mt-2 rounded-full bg-primary font-semibold px-2.5 py-1 text-sm text-on-primary hover:bg-primary-hover"
          >
            {positionOnly ? 'Back to the start' : 'Back to book'}
          </button>
        </div>
      )}
      {positionOnly ? (
        !temp && (
          <p className="text-sm text-ink-faint" data-testid="no-moves-yet">
            Play a move on the board to start a line.
          </p>
        )
      ) : (
        <>
          <h2 className="mb-1 font-book text-base font-semibold text-ink">Book moves</h2>
          <MoveTree />
        </>
      )}
    </div>
  )
}
