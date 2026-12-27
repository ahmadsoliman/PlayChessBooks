// SPDX-License-Identifier: GPL-3.0-or-later
import { useLesson } from '../../store/lessonStore'
import { introLines } from '../../lib/intro'
import { sideLineShown } from '../../lib/sideLines'
import { InlineLine, LastMoveLine, VariationParagraph } from '../study/BookText'

/** The whole book tree as compact, clickable inline notation (PRD §9). */
export function MoveTree() {
  const tree = useLesson((s) => s.tree)!
  const hideSideLines = useLesson((s) => s.hideSideLines)
  const currentId = useLesson((s) => (s.hideSideLines ? s.currentId : ''))
  const first = tree.root.children
  if (!first.length) return <p className="text-ink-faint">No moves.</p>
  return (
    <div className="leading-loose" data-testid="move-tree">
      <LastMoveLine />
      {/* The introduction's side lines are printed before the first move. */}
      {introLines(tree.root)
        .filter((line) => sideLineShown({ tree, hideSideLines, currentId }, line))
        .map((line) => (
          <VariationParagraph key={line.id} start={line} />
        ))}
      {/* Other alternatives to the first move follow it, like every other variation. */}
      <InlineLine start={first[0]} depth={-1} />
    </div>
  )
}
