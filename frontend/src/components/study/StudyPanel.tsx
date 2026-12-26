// SPDX-License-Identifier: GPL-3.0-or-later
import { useMemo } from 'react'
import { useLesson } from '../../store/lessonStore'
import type { MoveNode } from '../../types/lesson'
import { mainBlocks } from '../../lib/blocks'
import { hasIntro, introLines, leadIn } from '../../lib/intro'
import { CommentBlocks, LastMoveLine, MoveChip, VariationParagraph } from './BookText'
import { Breadcrumb } from './Breadcrumb'
import { GuessBar } from './GuessBar'
import { KeyMoments } from './KeyMoments'
import { LessonEndCard } from './LessonEndCard'
import { NavCard } from './NavCard'
import { RetryBar } from './RetryBar'

export function StudyPanel() {
  const lesson = useLesson((s) => s.lesson)!
  const tree = useLesson((s) => s.tree)!
  const revealedMain = useLesson((s) => s.revealedMain)
  const revealAll = useLesson((s) => s.revealAll)
  const introShown = useLesson((s) => s.introShown)
  const showIntro = useLesson((s) => s.showIntro)
  const seen = useLesson((s) => s.seenAlternatives)
  const lines = introLines(tree.root)
  const lead = leadIn(tree.root)
  const blocks = useMemo(() => mainBlocks(tree.mainLine, tree.parent), [tree])

  const visible = (n: MoveNode) => revealAll || (tree.mainIndex.get(n.id) ?? 0) <= revealedMain
  const introVisible = revealAll || introShown || revealedMain > 0
  const hiddenCount =
    tree.mainLine.length - 1 - (revealAll ? tree.mainLine.length - 1 : revealedMain)

  return (
    <div className="flex h-full flex-col">
      <Breadcrumb />
      <div
        className="flex-1 overflow-y-auto px-4 pb-6 font-book text-[1.02rem] sm:px-5"
        data-testid="study-text"
      >
        <KeyMoments />
        <LastMoveLine />
        {hasIntro(lesson) &&
          (introVisible ? (
            <section aria-label="Author's introduction">
              <div className="italic">
                <CommentBlocks blocks={lesson.intro} />
              </div>
              {lines.map((line) => (
                <VariationParagraph key={line.id} start={line} />
              ))}
              <div className="italic">
                <CommentBlocks blocks={lead} />
              </div>
            </section>
          ) : (
            <div className="my-3 rounded-2xl border-2 border-dashed border-line p-3 text-center font-sans lg:my-4 lg:p-5">
              <p className="mb-2 text-sm text-ink-soft lg:mb-3">
                Look at the position first. What would you play?
              </p>
              <button
                onClick={showIntro}
                className="rounded-full bg-primary px-4 py-2 text-sm font-semibold text-on-primary hover:bg-primary-hover"
              >
                Read the author's intro
              </button>
            </div>
          ))}
        {blocks.map((b, at) => {
          const shown = b.moves.filter(visible)
          const complete = shown.length === b.moves.length
          // Side lines opened by a guess show before the main move beside them.
          const early = complete ? [] : b.alternatives.filter((a) => seen.includes(a.id))
          if (!shown.length && !early.length) return null
          return (
            <section key={b.moves[0].id} className="my-3">
              {shown.length > 0 && (
                <>
                  {/* The text that leads in from the introduction is shown with it. */}
                  {(at > 0 || !lead.length) && <CommentBlocks blocks={shown[0].preComment} />}
                  <p className="leading-relaxed">
                    {shown.map((n, i) => (
                      <MoveChip key={n.id} n={n} forceNumber={i === 0} bold />
                    ))}
                  </p>
                </>
              )}
              {complete && (
                <>
                  <CommentBlocks blocks={b.moves[b.moves.length - 1].comment} />
                  {b.alternatives.map((alt) => (
                    <VariationParagraph key={alt.id} start={alt} />
                  ))}
                </>
              )}
              {early.map((alt) => (
                <VariationParagraph key={alt.id} start={alt} />
              ))}
            </section>
          )
        })}
        {hiddenCount > 0 && (
          <p
            className="mt-6 text-center font-sans text-xs text-ink-faint"
            data-testid="hidden-note"
          >
            The rest of the text appears as you play through the moves.
          </p>
        )}
        {lesson.headers.Result && (revealAll || revealedMain >= tree.mainLine.length - 1) && (
          <p className="mt-2 font-bold">{lesson.headers.Result}</p>
        )}
      </div>
      <RetryBar />
      <GuessBar />
      <NavCard />
      <LessonEndCard />
    </div>
  )
}
