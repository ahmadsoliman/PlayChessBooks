// SPDX-License-Identifier: GPL-3.0-or-later
import { node, parentOf, variationStarts } from '../../lib/tree'
import { awaitingGuess, useLesson, type LessonState } from '../../store/lessonStore'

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

/** Prompt and feedback for Guess the move (PRD §10.3). Nothing is scored or stored. */
export function GuessBar() {
  const s = useLesson()
  const waiting = awaitingGuess(s)
  const { guessFeedback: feedback, currentId, skipGuess, backToMainLine } = s
  const side = s.guess.side
  const line = sideLine(s)
  const atLineEnd = !!s.tree && !node(s.tree, currentId).children.length

  if (waiting) {
    const miss = feedback?.kind === 'miss' && feedback.nodeId === currentId
    return (
      <div
        className={`flex items-center gap-3 border-t px-4 py-3 ${
          miss ? 'border-red-300 bg-red-50' : 'border-amber-300 bg-amber-50'
        }`}
        role="status"
        data-testid="guess-bar"
      >
        <span className="flex-1 text-sm">
          {miss ? (
            <>
              <strong>{feedback.played} isn't mentioned in the book.</strong> Guess again.
            </>
          ) : (
            <>
              <strong>Your guess:</strong> what does {side === 'white' ? 'White' : 'Black'} play
              here? Make a move on the board.
            </>
          )}
        </span>
        <button
          onClick={skipGuess}
          className="rounded-full border border-line px-2.5 py-1 text-sm hover:bg-hover"
        >
          Show the move
        </button>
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
        className="flex flex-wrap items-center gap-2 border-t border-sky-300 bg-sky-50 px-4 py-3 text-sm"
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
    <div role="status" className="border-t border-green-300 bg-green-50 px-4 py-3 text-sm">
      ✓ You found the book move {feedback.book}.
    </div>
  )
}
