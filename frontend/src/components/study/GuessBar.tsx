// SPDX-License-Identifier: GPL-3.0-or-later
import { useEffect } from 'react'
import { hintRequest, missRequest, seenBookText, showLine } from '../../lib/coachFacts'
import { node, parentOf, variationStarts } from '../../lib/tree'
import { awaitingGuess, guessScore, useLesson, type LessonState } from '../../store/lessonStore'
import { useCoach } from '../../store/coachStore'
import { openPaywall, useLocks } from '../../lib/paywall'
import { LockBadge } from '../billing/LockBadge'
import { CoachReply } from '../coach/CoachReply'

/**
 * Guess the move, in a side line: the first move of the side line the board is in, and
 * whether the main move beside it is still hidden. Null on the main line or with guessing off.
 */
function sideLine(s: LessonState) {
  if (!s.tree || !s.guess.enabled || s.mode !== 'study' || s.temp || s.revealAll) return null
  const start = variationStarts(s.tree, s.currentId)[0]
  if (!start) return null
  const main = parentOf(s.tree, start.id)!.children[0]
  return { start, main, mainHidden: (s.tree.mainIndex.get(main.id) ?? 0) > s.revealedMain }
}

/** Prompt, hint and feedback for Guess the move (PRD §10.3), with the score so far. */
export function GuessBar() {
  const s = useLesson()
  const waiting = awaitingGuess(s)
  const { guessFeedback: feedback, currentId, skipGuess, showHint, backToMainLine } = s
  const score = guessScore(s.guessLog)
  const tally = score.asked ? (
    <span className="shrink-0 text-xs font-medium text-ink-soft" data-testid="guess-score">
      {score.found} of {score.asked} found
    </span>
  ) : null
  const side = s.guess.side
  const line = sideLine(s)
  const atLineEnd = !!s.tree && !node(s.tree, currentId).children.length

  if (waiting) {
    const miss = feedback?.kind === 'miss' && feedback.nodeId === currentId
    const hinted = s.hint?.nodeId === currentId
    const from = hinted && s.tree ? node(s.tree, currentId).children[0].uci.slice(0, 2) : null
    return (
      <div
        className={`flex flex-wrap items-center gap-x-3 gap-y-2 border-t px-4 py-3 ${
          miss ? 'border-red-300 bg-red-50' : 'border-amber-300 bg-amber-50'
        }`}
        role="status"
        data-testid="guess-bar"
        data-tour="guess"
      >
        <span className="min-w-0 flex-1 text-sm leading-snug">
          {miss ? (
            <>
              <strong>
                {feedback.sideLine
                  ? `${feedback.played} is a side line in the book, not the main move.`
                  : `${feedback.played} isn't mentioned in the book.`}
              </strong>{' '}
              Guess again.
            </>
          ) : (
            <>
              <strong>Your guess:</strong> what does {side === 'white' ? 'White' : 'Black'} play
              here?<span className="hidden sm:inline"> Make a move on the board.</span>
            </>
          )}
          {from && (
            <span className="block text-ink-soft" data-testid="hint-text">
              Hint: the piece on {from} moves.
            </span>
          )}
        </span>
        {tally}
        {!hinted && (
          <button
            onClick={showHint}
            title="Mark the piece to move (H)"
            className="rounded-full border border-line px-2.5 py-1 text-sm hover:bg-hover dark:border-ink-soft/40"
          >
            Hint
          </button>
        )}
        <button
          onClick={skipGuess}
          className="rounded-full border border-line px-2.5 py-1 text-sm hover:bg-hover dark:border-ink-soft/40"
        >
          Show the move
        </button>
        <CoachGuessHelp miss={miss ? feedback.played : null} hinted={hinted} />
      </div>
    )
  }

  if (line) {
    // A guess (or a step) took the board into a side line the author looks at.
    const guessed =
      feedback?.kind === 'alternative' && feedback.nodeId === line.start.id ? feedback : null
    const text = guessed
      ? `${guessed.played} is in the book, but as a side line, not the main line.`
      : `You're in a side line, not the main line.`
    const hint = line.mainHidden
      ? ' Play through it, then go back and guess the main move.'
      : ` The game went ${line.main.san}.`
    return (
      <div
        role="status"
        data-testid="side-line-bar"
        className="flex flex-wrap items-center gap-2 border-t border-sky-300 bg-sky-50 px-3 py-2 text-sm lg:px-4 lg:py-3"
      >
        <span className="flex-1">
          {guessed && '✓ '}
          {text}
          {hint}
        </span>
        {/* At the end of the line the card below offers the way back. */}
        {!atLineEnd && (
          <button
            onClick={backToMainLine}
            className="rounded-full border border-line bg-surface px-2.5 py-1 font-medium hover:bg-hover"
          >
            Back to main line
          </button>
        )}
      </div>
    )
  }

  if (!feedback || feedback.kind !== 'match') return null
  return (
    <div
      role="status"
      className="flex items-center gap-3 border-t border-green-300 bg-green-50 px-3 py-2 text-sm lg:px-4 lg:py-3"
    >
      <span className="flex-1">✓ You found the book move {feedback.book}.</span>
      {tally}
    </div>
  )
}

const small =
  'relative rounded-full border border-line bg-surface px-2.5 py-0.5 text-xs font-medium hover:bg-hover'

/**
 * The coach in the guess bar: why a missed guess doesn't work (on its own with "Explain missed
 * guesses" on, else on tap), and a coach hint once the first hint was used. The book move is
 * still hidden here, so a missed-guess answer never gets it; a hint gets it but never names it.
 */
function CoachGuessHelp({ miss, hinted }: { miss: string | null; hinted: boolean }) {
  const s = useLesson()
  const available = useCoach((c) => c.available)
  const locks = useLocks()
  // Without the plan the buttons show a lock and open the offer, and nothing is asked unasked.
  const locked = locks.coach
  const missTips = useCoach((c) => c.missTips) && locks.ready && !locked
  const tips = useCoach((c) => c.tips)
  const tip = useCoach((c) => c.tip)
  const hideTip = useCoach((c) => c.hideTip)
  const lessonId = s.lesson?.id ?? ''
  const at = s.tree ? node(s.tree, s.currentId) : null
  const missKey = miss && at ? `miss|${lessonId}|${at.id}|${miss}` : null
  const hintKey = at ? `hint|${lessonId}|${at.id}` : null

  const askMiss = () => {
    if (locked) return openPaywall('coach')
    if (!missKey || !at || !miss) return
    const st = useLesson.getState()
    void tip(missKey, () => missRequest(at.fenAfter, miss, seenBookText(st)), true)
  }

  useEffect(() => {
    if (available && missTips && missKey && !useCoach.getState().tips[missKey]) askMiss()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [available, missTips, missKey])

  if (!available || !at) return null
  const missTip = missKey ? tips[missKey] : undefined
  const hintTip = hintKey ? tips[hintKey] : undefined
  const main = at.children[0]

  if (!missKey && !hinted) return null
  return (
    <div className="flex basis-full flex-wrap items-start gap-2 text-sm">
      {missKey && !missTip && (
        <button type="button" className={small} onClick={askMiss}>
          ✦ Why not {miss}?{locked && <LockBadge />}
        </button>
      )}
      {missKey && missTip && <TipView tipKey={missKey} label={`Why not ${miss}?`} hide={hideTip} />}
      {hinted && main && !hintTip && (
        <button
          type="button"
          className={small}
          onClick={() => {
            if (locked) return openPaywall('coach')
            const st = useLesson.getState()
            void tip(hintKey!, () => hintRequest(at.fenAfter, main.uci, seenBookText(st)), true)
          }}
        >
          ✦ Coach hint{locked && <LockBadge />}
        </button>
      )}
      {hinted && hintTip && <TipView tipKey={hintKey!} label="Coach hint" hide={hideTip} />}
    </div>
  )
}

function TipView({
  tipKey,
  label,
  hide,
}: {
  tipKey: string
  label: string
  hide: (key: string, hidden: boolean) => void
}) {
  const t = useCoach((c) => c.tips[tipKey])
  if (!t) return null
  return (
    <span
      className="mt-1.5 block rounded-xl bg-surface/80 px-2.5 py-1.5 text-ink"
      data-testid="coach-tip"
    >
      <span className="flex items-center gap-2 text-xs font-semibold text-ink-soft">
        <span>✦ Coach · {label}</span>
        {(t.reply || t.error) && (
          <button
            type="button"
            className="ml-auto font-medium underline-offset-2 hover:underline"
            aria-expanded={!t.hidden}
            onClick={() => hide(tipKey, !t.hidden)}
          >
            {t.hidden ? 'Show' : 'Hide'}
          </button>
        )}
      </span>
      {t.loading && <span className="block text-ink-soft">The coach is thinking…</span>}
      {!t.hidden && t.error && <span className="block text-red-700">{t.error}</span>}
      {!t.hidden && t.reply && (
        <CoachReply
          compact
          reply={t.reply}
          onLine={(from, moves, upTo) => showLine(t.positions?.[from], moves, upTo)}
        />
      )}
    </span>
  )
}
