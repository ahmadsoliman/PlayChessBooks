// SPDX-License-Identifier: GPL-3.0-or-later
import { useMemo } from 'react'
import { moveNag } from '../../lib/nag'
import { anchorIndex, keyMoments } from '../../lib/tree'
import { useLesson } from '../../store/lessonStore'
import { moveLabel } from '../../lib/display'

/** Jump list of !!, !, ?, ?? moves the user has already reached (PRD §10.3). */
export function KeyMoments() {
  const tree = useLesson((s) => s.tree)!
  const revealedMain = useLesson((s) => s.revealedMain)
  const revealAll = useLesson((s) => s.revealAll)
  const goTo = useLesson((s) => s.goTo)
  const all = useMemo(() => keyMoments(tree), [tree])
  const shown = all.filter((n) => revealAll || anchorIndex(tree, n.id) <= revealedMain)
  if (!shown.length) return null
  return (
    <div className="sticky top-0 z-10 -mx-4 mb-2 flex gap-1 overflow-x-auto bg-white shadow-[0_4px_4px_-4px_rgba(0,0,0,0.15)] px-4 py-2 text-xs">
      <span className="shrink-0 self-center font-semibold text-stone-500">Key moments</span>
      {shown.map((n) => {
        const nag = moveNag(n.nags)!
        return (
          <button
            key={n.id}
            onClick={() => goTo(n.id)}
            className="shrink-0 rounded-full border border-stone-300 px-2 py-0.5 hover:bg-stone-100"
            title={nag.label}
            aria-label={`Key moment ${moveLabel(tree, n, true)}${nag.glyph}`}
          >
            {moveLabel(tree, n, true)}
            <span className={`font-bold ${nag.text}`}>{nag.glyph}</span>
          </button>
        )
      })}
    </div>
  )
}
