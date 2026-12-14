// SPDX-License-Identifier: GPL-3.0-or-later
// The Coach panel under the book text in Study and Explore (docs/ai-coach.md): quick
// questions about the move on the board, a box to ask anything about the position, and the
// conversation for this position.
import { useEffect, useRef, useState } from 'react'
import { COACH_DISCLAIMER, COACH_LIMITS } from '../../lib/coach'
import { boardMove, moveBookText, panelRequest, showLine } from '../../lib/coachFacts'
import { awaitingGuess, currentFen, useLesson } from '../../store/lessonStore'
import { historyOf, threadKey, useCoach, type Turn } from '../../store/coachStore'
import { CoachReply, CoachThinking } from './CoachReply'

const chip =
  'rounded-full border border-line bg-surface px-3 py-1 text-sm font-medium hover:bg-hover disabled:opacity-50'

export function CoachPanel() {
  const s = useLesson()
  const lesson = s.lesson!
  const fen = currentFen(s)
  const key = threadKey(lesson.id, fen)
  const turns = useCoach((c) => c.threads[key]) ?? []
  const loading = useCoach((c) => c.loading === key)
  const busy = useCoach((c) => c.loading !== null)
  const remaining = useCoach((c) => c.remaining)
  const ask = useCoach((c) => c.ask)
  const setOpen = useCoach((c) => c.setOpen)
  const [text, setText] = useState('')
  const end = useRef<HTMLDivElement>(null)

  useEffect(() => {
    end.current?.scrollIntoView?.({ block: 'nearest' })
  }, [turns.length, loading])

  const b = boardMove(s)
  // In Study a book move the user is still to guess is never asked about.
  const guessing = awaitingGuess(s)
  const hasText = !!moveBookText(s)
  const facts = () => useLesson.getState()

  const send = (question: string) => {
    const q = question.trim().slice(0, COACH_LIMITS.question)
    if (!q) return
    setText('')
    const history = historyOf(useCoach.getState().threads[key] ?? [])
    void ask(key, { text: q, kind: 'ask' }, () => panelRequest(facts(), 'ask', q, history))
  }

  return (
    <section
      aria-label="AI coach"
      data-testid="coach-panel"
      className="flex shrink-0 flex-col border-t-2 border-primary/40 bg-sunken/60 lg:max-h-[45%]"
    >
      <div className="flex items-center gap-2 border-b border-line-soft px-4 py-1.5">
        <h2 className="text-sm font-semibold">
          <span aria-hidden="true">✦ </span>Coach
        </h2>
        {remaining !== null && (
          <span className="text-xs text-ink-faint" data-testid="coach-remaining">
            {remaining} {remaining === 1 ? 'question' : 'questions'} left today
          </span>
        )}
        <button
          type="button"
          onClick={() => setOpen(false)}
          aria-label="Close the coach"
          className="ml-auto flex h-8 w-8 items-center justify-center rounded-full text-ink-soft hover:bg-hover hover:text-ink"
        >
          ✕
        </button>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-4 py-2 text-[0.95rem]">
        <div className="flex flex-wrap gap-2">
          {b.move ? (
            <button
              className={chip}
              disabled={busy}
              onClick={() =>
                void ask(key, { text: `Why ${b.move!.san}?`, kind: 'why_move' }, () =>
                  panelRequest(facts(), 'why_move'),
                )
              }
            >
              Why {b.move.san}?
            </button>
          ) : (
            <button className={chip} disabled={busy} onClick={() => send("What's the plan here?")}>
              What's the plan here?
            </button>
          )}
          {hasText && (
            <button
              className={chip}
              disabled={busy}
              onClick={() =>
                void ask(key, { text: 'Explain the author’s words', kind: 'explain_text' }, () =>
                  panelRequest(facts(), 'explain_text'),
                )
              }
            >
              Explain the author
            </button>
          )}
        </div>
        {guessing && (
          <p className="mt-2 text-xs text-ink-soft">
            The coach only talks about moves you've seen, so it won't give away your guess.
          </p>
        )}
        <div className="mt-2 space-y-3" aria-live="polite">
          {turns.map((t, i) => (
            <TurnView key={i} turn={t} />
          ))}
          {loading && <CoachThinking />}
          <div ref={end} />
        </div>
      </div>
      <form
        className="flex items-center gap-2 border-t border-line-soft px-3 py-2"
        onSubmit={(e) => {
          e.preventDefault()
          send(text)
        }}
      >
        <input
          value={text}
          onChange={(e) => setText(e.target.value)}
          maxLength={COACH_LIMITS.question}
          placeholder="Ask about this position, e.g. what about ...g5?"
          aria-label="Ask the coach"
          className="min-w-0 flex-1 rounded-full border border-line bg-surface px-3 py-1.5 text-sm"
        />
        <button
          type="submit"
          disabled={busy || !text.trim()}
          className="rounded-full bg-primary px-3.5 py-1.5 text-sm font-semibold text-on-primary hover:bg-primary-hover disabled:opacity-50"
        >
          Ask
        </button>
      </form>
      <p className="px-4 pb-2 text-[0.7rem] text-ink-faint">{COACH_DISCLAIMER}</p>
    </section>
  )
}

function TurnView({ turn }: { turn: Turn }) {
  if (turn.role === 'user')
    return (
      <p className="ml-auto w-fit max-w-[85%] rounded-2xl rounded-br-sm bg-primary/10 px-3 py-1.5 text-sm">
        {turn.text}
      </p>
    )
  if (turn.error || !turn.reply)
    return (
      <p className="text-sm text-red-700" role="alert">
        {turn.text}
      </p>
    )
  return (
    <div className="font-book">
      <CoachReply
        reply={turn.reply}
        onLine={(from, moves, upTo) => showLine(turn.positions?.[from], moves, upTo)}
      />
      {turn.reply.dropped > 0 && (
        <p className="mt-1 font-sans text-xs text-ink-faint">
          Part of this answer was left out because it couldn't be checked.
        </p>
      )}
    </div>
  )
}
