// SPDX-License-Identifier: GPL-3.0-or-later
import { useLesson } from '../../store/lessonStore'
import { InlineLine } from '../study/BookText'

/** The whole book tree as compact, clickable inline notation (PRD §9). */
export function MoveTree() {
  const tree = useLesson((s) => s.tree)!
  const first = tree.root.children
  if (!first.length) return <p className="text-ink-faint">No moves.</p>
  return (
    <div className="leading-loose" data-testid="move-tree">
      <InlineLine start={first[0]} depth={-1} />
      {first.slice(1).map((alt) => (
        <span key={alt.id} className="text-sky-800">
          {' ('}
          <InlineLine start={alt} depth={0} />
          {') '}
        </span>
      ))}
    </div>
  )
}
