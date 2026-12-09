// SPDX-License-Identifier: GPL-3.0-or-later
import { awaitingGuess, useLesson } from '../../store/lessonStore'

/** Prompt and feedback for Guess the move (PRD §10.3). Nothing is scored or stored. */
export function GuessBar() {
  const waiting = useLesson(awaitingGuess)
  const feedback = useLesson((s) => s.guessFeedback)
  const skip = useLesson((s) => s.skipGuess)
  const side = useLesson((s) => s.guess.side)
  if (waiting) {
    return (
      <div
        className="flex items-center gap-3 border-t border-amber-300 bg-amber-50 px-4 py-3"
        role="status"
      >
        <span className="flex-1 text-sm">
          <strong>Your guess:</strong> what does {side === 'white' ? 'White' : 'Black'} play here?
          Make a move on the board.
        </span>
        <button
          onClick={skip}
          className="rounded border border-stone-400 px-2 py-1 text-sm hover:bg-white"
        >
          Show the move
        </button>
      </div>
    )
  }
  if (!feedback) return null
  const text =
    feedback.kind === 'match'
      ? `You found the book move ${feedback.book}.`
      : feedback.kind === 'alternative'
        ? `${feedback.played} is discussed in the book as an alternative. The game went ${feedback.book}.`
        : `You played ${feedback.played}. The book move is ${feedback.book}.`
  return (
    <div
      role="status"
      className={`border-t px-4 py-3 text-sm ${
        feedback.kind === 'match' ? 'border-green-300 bg-green-50' : 'border-stone-300 bg-stone-50'
      }`}
    >
      {feedback.kind === 'match' ? '✓ ' : ''}
      {text}
    </div>
  )
}
