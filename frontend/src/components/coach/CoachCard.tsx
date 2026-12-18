// SPDX-License-Identifier: GPL-3.0-or-later
// "Ask once, show the answer": a button that asks the coach one question and shows the
// answer under it. Used by the lesson end card and Play (docs/ai-coach.md, phase 3).
import { useEffect, useRef, useState, type ReactNode } from 'react'
import {
  askCoach,
  COACH_DISCLAIMER,
  coachErrorText,
  type CoachReply as Reply,
  type CoachRequest,
} from '../../lib/coach'
import { onNoAccess, openPaywall, useLocks } from '../../lib/paywall'
import { LockBadge } from '../billing/LockBadge'
import { CoachReply, CoachThinking } from './CoachReply'

type State =
  | { kind: 'idle' }
  | { kind: 'working'; note: string | null }
  | { kind: 'answer'; reply: Reply }
  | { kind: 'error'; text: string }

export function CoachCard({
  label,
  build,
  testid,
  disabled,
  icon = '✦',
}: {
  label: string
  /** Builds the question; `note` shows progress while it works (e.g. engine checks). */
  build: (note: (text: string) => void, signal: AbortSignal) => Promise<CoachRequest | null>
  testid: string
  disabled?: boolean
  icon?: ReactNode
}) {
  const locked = useLocks().coach
  const [state, setState] = useState<State>({ kind: 'idle' })
  const abort = useRef<AbortController | null>(null)
  useEffect(() => () => abort.current?.abort(), [])

  const ask = async () => {
    // Without the plan: the offer, with the free week one tap away.
    if (locked) return openPaywall('coach')
    abort.current?.abort()
    const ctl = new AbortController()
    abort.current = ctl
    setState({ kind: 'working', note: null })
    try {
      const req = await build(
        (note) => !ctl.signal.aborted && setState({ kind: 'working', note }),
        ctl.signal,
      )
      if (ctl.signal.aborted) return
      if (!req) return setState({ kind: 'idle' })
      setState({ kind: 'working', note: null })
      const reply = await askCoach(req, ctl.signal)
      if (!ctl.signal.aborted) setState({ kind: 'answer', reply })
    } catch (e) {
      if (ctl.signal.aborted) return
      if (onNoAccess(e, 'coach')) return setState({ kind: 'idle' })
      setState({ kind: 'error', text: coachErrorText(e) })
    }
  }

  return (
    <div className="space-y-2" data-testid={testid}>
      {state.kind !== 'answer' && (
        <button
          type="button"
          onClick={ask}
          disabled={disabled || state.kind === 'working'}
          aria-label={locked ? `${label} (comes with the free week)` : undefined}
          className="relative inline-flex items-center gap-1.5 rounded-full border border-line bg-surface px-3 py-1.5 text-sm font-medium hover:bg-hover disabled:opacity-50"
        >
          <span aria-hidden="true" className="text-primary">
            {icon}
          </span>
          {label}
          {locked && <LockBadge />}
        </button>
      )}
      {state.kind === 'working' &&
        (state.note ? (
          <p className="text-sm text-ink-soft" role="status" data-testid="coach-progress">
            {state.note}
          </p>
        ) : (
          <CoachThinking />
        ))}
      {state.kind === 'error' && (
        <p className="text-sm text-red-700" role="alert">
          {state.text}
        </p>
      )}
      {state.kind === 'answer' && (
        <div className="rounded-xl border border-line bg-surface px-3 py-2 text-sm text-ink shadow-sm">
          <p className="mb-1 flex items-center gap-1.5 text-xs font-semibold tracking-wide text-ink-soft uppercase">
            <span aria-hidden="true" className="text-primary">
              {icon}
            </span>
            Coach
          </p>
          {state.reply.paragraphs.length ? (
            <CoachReply reply={state.reply} />
          ) : (
            <p>The coach couldn't explain this one.</p>
          )}
          <p className="mt-2 text-xs text-ink-faint">
            {COACH_DISCLAIMER}
            {state.reply.remaining != null && ` ${state.reply.remaining} explanations left today.`}
          </p>
        </div>
      )}
    </div>
  )
}
