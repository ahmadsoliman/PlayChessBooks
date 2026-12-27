// SPDX-License-Identifier: GPL-3.0-or-later
import { previewProps } from '../../lib/movePreview'
import type { MoveNode } from '../../types/lesson'
import { moveNag } from '../../lib/nag'
import { shownChildren, sideLineShown } from '../../lib/sideLines'
import { nextAlternative, node, variationStarts } from '../../lib/tree'
import { awaitingGuess, useLesson } from '../../store/lessonStore'
import { moveLabel } from '../../lib/display'

/**
 * Fork card at a position with variations, end-of-variation card, or off-book card
 * (PRD §10.2). Sits under the text.
 */
export function NavCard() {
  const tree = useLesson((s) => s.tree)!
  const currentId = useLesson((s) => s.currentId)
  const hideSideLines = useLesson((s) => s.hideSideLines)
  const temp = useLesson((s) => s.temp)
  const revealedMain = useLesson((s) => s.revealedMain)
  const revealAll = useLesson((s) => s.revealAll)
  const waiting = useLesson(awaitingGuess)
  // Retry mistakes has its own bar: no forks or line ends in between.
  const retrying = useLesson((s) => !!s.retry)
  const { goTo, backToMainLine, nextAlt, clearTemp } = useLesson.getState()

  if (temp) {
    return (
      <Card tone="violet">
        <span className="flex-1">You left the book. Your moves are not saved.</span>
        <Btn onClick={clearTemp}>Back to book moves</Btn>
      </Card>
    )
  }
  if (waiting || retrying) return null

  const cur = node(tree, currentId)
  const view = { tree, hideSideLines, currentId }
  const choices = shownChildren(view, cur)
  if (choices.length > 1) {
    // Don't spoil main-line moves the reader hasn't reached.
    const main = choices[0]
    const mainIdx = tree.mainIndex.get(main.id)
    const hidden = !revealAll && mainIdx !== undefined && mainIdx > revealedMain
    if (hidden) {
      return (
        <Card tone="sky">
          <span className="flex-1">The author looks at more than one move here.</span>
          <Btn onClick={() => goTo(main.id)}>Continue →</Btn>
        </Card>
      )
    }
    return (
      <Card tone="sky" testId="fork-card">
        <span className="w-full text-xs font-semibold text-ink-soft">Choose a line</span>
        {choices.map((c, i) => {
          const nag = moveNag(c.nags)
          return (
            <Btn key={c.id} onClick={() => goTo(c.id)} primary={i === 0} preview={c}>
              {i === 0 ? 'Main: ' : 'Alternative: '}
              {moveLabel(tree, c, true)}
              {nag && (
                <span className={`font-bold ${nag.text} ${i === 0 ? 'dark:text-on-primary' : ''}`}>
                  {nag.glyph}
                </span>
              )}
              {i === 0 ? ' →' : i === 1 ? ' ↓' : ''}
            </Btn>
          )
        })}
      </Card>
    )
  }

  const inVariation = variationStarts(tree, currentId).length > 0
  if (!cur.children.length && inVariation) {
    const next = nextAlternative(tree, currentId)
    const alt = next && sideLineShown(view, next) ? next : null
    return (
      <Card tone="stone" testId="end-card">
        <span className="flex-1">End of this line.</span>
        {alt && (
          <Btn onClick={nextAlt} preview={alt}>
            Next alternative: {moveLabel(tree, alt, true)}
          </Btn>
        )}
        <Btn onClick={backToMainLine} primary>
          Back to main line
        </Btn>
      </Card>
    )
  }
  return null
}

function Card({
  children,
  tone,
  testId,
}: {
  children: React.ReactNode
  tone: 'sky' | 'stone' | 'violet'
  testId?: string
}) {
  const tones = {
    sky: 'border-sky-300 bg-sky-50',
    stone: 'border-line bg-sunken',
    violet: 'border-violet-300 bg-violet-50',
  }
  return (
    <div
      data-testid={testId}
      className={`flex flex-wrap items-center gap-2 border-t px-3 py-2 text-sm leading-snug lg:px-4 lg:py-3 ${tones[tone]}`}
    >
      {children}
    </div>
  )
}

function Btn({
  children,
  onClick,
  primary,
  preview,
}: {
  /** A move button shows the board after the move on hover. */
  preview?: MoveNode
  children: React.ReactNode
  onClick: () => void
  primary?: boolean
}) {
  return (
    <button
      onClick={onClick}
      {...previewProps(preview?.fenAfter, preview?.uci)}
      className={`rounded-full px-3 py-1 font-medium lg:py-1.5 ${
        primary
          ? 'bg-primary text-on-primary hover:bg-primary-hover'
          : 'border border-line bg-surface hover:bg-hover'
      }`}
    >
      {children}
    </button>
  )
}
