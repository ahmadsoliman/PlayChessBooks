// SPDX-License-Identifier: GPL-3.0-or-later
import { previewProps } from '../../lib/movePreview'
import { variationStarts } from '../../lib/tree'
import { useLesson } from '../../store/lessonStore'
import { DEPTH_TEXT, moveLabel } from '../../lib/display'

/** Where am I: Main › 2. Kg6! › 2... Bf7+ (PRD §10.2). */
export function Breadcrumb() {
  const tree = useLesson((s) => s.tree)!
  const currentId = useLesson((s) => s.currentId)
  const temp = useLesson((s) => s.temp)
  const goTo = useLesson((s) => s.goTo)
  const backToSplit = useLesson((s) => s.backToSplit)
  const starts = variationStarts(tree, temp?.baseId ?? currentId)
  if (!starts.length && !temp) return null
  return (
    <nav
      aria-label="Variation path"
      className="flex flex-wrap items-center gap-1 border-b border-line-soft bg-sunken px-4 py-1.5 text-sm lg:py-2"
    >
      <button className="font-semibold hover:underline" onClick={() => goTo(tree.mainLine[0].id)}>
        Main
      </button>
      {starts.map((s, i) => (
        <span key={s.id} className="flex items-center gap-1">
          <span aria-hidden>›</span>
          <button
            className={`hover:underline ${DEPTH_TEXT[i % DEPTH_TEXT.length]}`}
            onClick={() => goTo(s.id)}
            {...previewProps(s.fenAfter, s.uci)}
          >
            {moveLabel(tree, s, true)}
          </button>
        </span>
      ))}
      {temp && (
        <span className="flex items-center gap-1">
          <span aria-hidden>›</span>
          <span className="text-violet-700">your moves</span>
        </span>
      )}
      <button
        onClick={backToSplit}
        className="ml-auto rounded-full border border-line px-2.5 py-1 text-xs font-medium hover:bg-hover"
        title="Back to where this variation started (↑)"
      >
        ↑ Back to split
      </button>
    </nav>
  )
}
