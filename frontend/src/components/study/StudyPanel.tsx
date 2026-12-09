// SPDX-License-Identifier: GPL-3.0-or-later
import { useMemo } from 'react'
import { useLesson } from '../../store/lessonStore'
import type { MoveNode } from '../../types/lesson'
import { mainBlocks } from '../../lib/blocks'
import { CommentBlocks, MoveChip, VariationParagraph } from './BookText'
import { Breadcrumb } from './Breadcrumb'
import { GuessBar } from './GuessBar'
import { KeyMoments } from './KeyMoments'
import { NavCard } from './NavCard'

export function StudyPanel() {
  const lesson = useLesson((s) => s.lesson)!
  const tree = useLesson((s) => s.tree)!
  const revealedMain = useLesson((s) => s.revealedMain)
  const revealAll = useLesson((s) => s.revealAll)
  const introShown = useLesson((s) => s.introShown)
  const showIntro = useLesson((s) => s.showIntro)
  const blocks = useMemo(() => mainBlocks(tree.mainLine, tree.parent), [tree])

  const visible = (n: MoveNode) => revealAll || (tree.mainIndex.get(n.id) ?? 0) <= revealedMain
  const introVisible = revealAll || introShown || revealedMain > 0
  const hiddenCount =
    tree.mainLine.length - 1 - (revealAll ? tree.mainLine.length - 1 : revealedMain)

  return (
    <div className="flex h-full flex-col">
      <Breadcrumb />
      <div className="flex-1 overflow-y-auto px-4 pb-4" data-testid="study-text">
        <KeyMoments />
        {lesson.intro.length > 0 &&
          (introVisible ? (
            <section aria-label="Author's introduction" className="italic">
              <CommentBlocks blocks={lesson.intro} />
            </section>
          ) : (
            <div className="my-4 rounded-lg border border-dashed border-stone-400 p-4 text-center">
              <p className="mb-3 text-sm text-stone-600">
                Look at the position first. What would you play?
              </p>
              <button
                onClick={showIntro}
                className="rounded bg-stone-800 px-3 py-1.5 text-sm text-white hover:bg-stone-700"
              >
                Read the author's intro
              </button>
            </div>
          ))}
        {blocks.map((b) => {
          const shown = b.moves.filter(visible)
          if (!shown.length) return null
          const complete = shown.length === b.moves.length
          return (
            <section key={b.moves[0].id} className="my-3">
              <CommentBlocks blocks={shown[0].preComment} />
              <p className="leading-relaxed">
                {shown.map((n, i) => (
                  <MoveChip key={n.id} n={n} forceNumber={i === 0} bold />
                ))}
              </p>
              {complete && (
                <>
                  <CommentBlocks blocks={b.moves[b.moves.length - 1].comment} />
                  {b.alternatives.map((alt) => (
                    <VariationParagraph key={alt.id} start={alt} />
                  ))}
                </>
              )}
            </section>
          )
        })}
        {hiddenCount > 0 && (
          <p className="mt-4 text-center text-xs text-stone-500" data-testid="hidden-note">
            The rest of the text appears as you play through the moves.
          </p>
        )}
        {lesson.headers.Result && (revealAll || revealedMain >= tree.mainLine.length - 1) && (
          <p className="mt-2 font-bold">{lesson.headers.Result}</p>
        )}
      </div>
      <GuessBar />
      <NavCard />
    </div>
  )
}
