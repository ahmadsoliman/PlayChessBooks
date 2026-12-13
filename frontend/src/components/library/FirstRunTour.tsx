// SPDX-License-Identifier: GPL-3.0-or-later
import { useEffect, useState } from 'react'
import { repo } from '../../lib/repo'
import { navigate } from '../../lib/router'

const KEY = 'tour:done'

const STEPS = [
  {
    title: 'Bring in a page',
    text: 'Snap a chess book page with a diagram, or open a PDF book. The app reads the board, the moves and the author’s notes.',
  },
  {
    title: 'Study it move by move',
    text: 'The author’s notes stay hidden until you reach the move they belong to, so the book can’t spoil what comes next.',
  },
  {
    title: 'Guess the move',
    text: 'Find the book’s moves yourself. Stuck? Ask for a hint. At the end you see your score and the next lesson.',
  },
]

/**
 * Three short cards for someone whose library is empty. Skippable at any step; once skipped
 * or finished it never shows again (and the library only shows it while it has no lessons).
 */
export function FirstRunTour() {
  const [show, setShow] = useState(false)
  const [step, setStep] = useState(0)
  useEffect(() => {
    let live = true
    try {
      if (localStorage.getItem(`pcb-${KEY}`)) return
    } catch {
      // No local storage: the account setting decides.
    }
    void Promise.resolve()
      .then(() => repo().getSetting<boolean>(KEY))
      .then((done) => live && !done && setShow(true))
      .catch(() => undefined)
    return () => {
      live = false
    }
  }, [])
  if (!show) return null

  const done = () => {
    setShow(false)
    try {
      localStorage.setItem(`pcb-${KEY}`, '1')
    } catch {
      // Private mode: the account setting still remembers.
    }
    void Promise.resolve()
      .then(() => repo().putSettings([{ key: KEY, value: true }]))
      .catch(() => undefined)
  }
  const s = STEPS[step]
  const last = step === STEPS.length - 1
  return (
    <section
      aria-label="Welcome tour"
      data-testid="first-run-tour"
      className="mt-6 rounded-2xl border border-line bg-surface p-5 shadow-lift"
    >
      <div className="flex items-center gap-2">
        <span className="text-xs font-semibold tracking-wide text-ink-faint uppercase">
          Quick tour · {step + 1} of {STEPS.length}
        </span>
        <button
          onClick={done}
          className="ml-auto rounded-full px-3 py-1 text-sm font-medium text-ink-soft hover:bg-hover hover:text-ink"
        >
          Skip
        </button>
      </div>
      <h2 className="mt-2 font-book text-xl font-semibold">{s.title}</h2>
      <p className="mt-1 max-w-prose text-ink-soft">{s.text}</p>
      <div className="mt-4 flex items-center gap-2">
        <div className="mr-auto flex gap-1.5" aria-hidden="true">
          {STEPS.map((_, i) => (
            <span
              key={i}
              className={`h-1.5 w-6 rounded-full ${i <= step ? 'bg-marker' : 'bg-hover'}`}
            />
          ))}
        </div>
        {step > 0 && (
          <button
            onClick={() => setStep(step - 1)}
            className="rounded-full border border-line px-4 py-2 text-sm font-medium hover:bg-hover"
          >
            Back
          </button>
        )}
        {last ? (
          <button
            onClick={() => {
              done()
              navigate('/sample')
            }}
            className="rounded-full bg-primary px-4 py-2 text-sm font-semibold text-on-primary hover:bg-primary-hover"
          >
            Try the sample lesson
          </button>
        ) : (
          <button
            onClick={() => setStep(step + 1)}
            className="rounded-full bg-primary px-4 py-2 text-sm font-semibold text-on-primary hover:bg-primary-hover"
          >
            Next
          </button>
        )}
      </div>
    </section>
  )
}
