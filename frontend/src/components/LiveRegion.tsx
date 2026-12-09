// SPDX-License-Identifier: GPL-3.0-or-later
import { describeMove } from '../lib/position'
import { node } from '../lib/tree'
import { moverOf, useLesson } from '../store/lessonStore'

/** Announces the current move to screen readers ("Black king to e7"). */
export function LiveRegion() {
  const text = useLesson((s) => {
    if (!s.tree) return ''
    if (s.temp?.moves.length) {
      const m = s.temp.moves[s.temp.moves.length - 1]
      const mover = m.fen.split(' ')[1] === 'b' ? 'white' : 'black'
      return describeMove(m.san, mover)
    }
    const n = node(s.tree, s.currentId)
    return n.san ? describeMove(n.san, moverOf(n)) : 'Start position'
  })
  return (
    <div aria-live="polite" className="sr-only" data-testid="live-region">
      {text}
    </div>
  )
}
