// SPDX-License-Identifier: GPL-3.0-or-later
// A guided tour of a screen (PRD §26): one card a step, next to what it is about, which is lit
// while the rest is dimmed. It opens by itself the first time the screen is ready, and again
// from the "?" sheet. It is a modal dialog, so keys and clicks don't reach the page under it.
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { TOURS, TOUR_TEXT, type Look, type TourId, type TourStep } from '../../content/tours'
import { useAuth } from '../../lib/auth'
import type { Area } from '../../lib/placeMenu'
import { findSeen, marked, markTourSeen, placeCard, tourSeen } from '../../lib/tour'
import { useTour } from '../../store/tourStore'

/** Marks the tour's dialog: a press on it is not a press beside the page's open menu. */
export const TOUR_DIALOG = 'data-tour-dialog'

/** Before the first card: the page draws first. */
const SETTLE_MS = 400
const LOOK_AGAIN_MS = 250
/** Room between what is lit and the dimmed part, and between that and the window's edge. */
const PAD = 5
const EDGE = 2

const look = (): Look => ({
  sees: (name) => findSeen(name) !== null,
  touch: window.matchMedia?.('(hover: none)').matches ?? false,
})

/** What of a step's things is on screen now. */
const litBy = (step: TourStep): Area[] =>
  step.at.flatMap((name) => {
    const seen = findSeen(name)
    if (!seen) return []
    const { left, top, right, bottom } = seen.area
    return [
      {
        left: Math.max(EDGE, left - PAD),
        top: Math.max(EDGE, top - PAD),
        right: Math.min(
          (document.documentElement.clientWidth || window.innerWidth) - EDGE,
          right + PAD,
        ),
        bottom: Math.min(window.innerHeight - EDGE, bottom + PAD),
      },
    ]
  })

const canShow = (step: TourStep) => !!step.missing || step.at.some((name) => findSeen(name))

/** The next step that has something to show, from `at` on (or back). -1: there is none. */
function stepFrom(steps: TourStep[], at: number, by: 1 | -1): number {
  for (let i = at; steps[i]; i += by) if (canShow(steps[i])) return i
  return -1
}

/** Everything the card shows that depends on what is on screen. */
interface Shot {
  lit: Area[]
  text: string
  n: number
  total: number
  view: { width: number; height: number }
}

function shoot(steps: TourStep[], at: number): Shot {
  const step = steps[at]
  const lit = litBy(step)
  const shown = steps.map((s, i) => i === at || canShow(s))
  return {
    lit,
    text:
      !lit.length && step.missing
        ? step.missing
        : typeof step.text === 'string'
          ? step.text
          : step.text(look()),
    n: shown.slice(0, at + 1).filter(Boolean).length,
    total: shown.filter(Boolean).length,
    view: { width: window.innerWidth, height: window.innerHeight },
  }
}

/** The page is free for a tour: no dialog is open, and the reader isn't typing. */
const free = () =>
  !document.querySelector('dialog[open]') &&
  !document.activeElement?.matches('input, select, textarea')

export function Tour({
  id,
  ready,
  onStep,
}: {
  id: TourId
  /** The screen shows what the tour is about, and the reader isn't in the middle of something. */
  ready: boolean
  /** A step came on screen (by its id), or the tour is over (null). */
  onStep?: (step: string | null) => void
}) {
  const steps = TOURS[id]
  const [at, setAt] = useState<number | null>(null)
  const auth = useAuth().status
  const signedIn = auth === 'signedIn'
  const asked = useTour((t) => t.asked === id)
  const running = at !== null

  // Open it: at once when asked for on the "?" sheet, else when it is new to the reader.
  useEffect(() => {
    if (!ready || running || (!asked && auth === 'loading')) return
    let live = true
    let timer = 0
    const start = () => {
      if (!live) return
      const first = free() ? stepFrom(steps, 0, 1) : -1
      // Its first step waits until what it points at is there.
      if (first !== 0) {
        timer = window.setTimeout(start, LOOK_AGAIN_MS)
        return
      }
      useTour.setState({ running: id, asked: null })
      setAt(first)
    }
    if (asked) start()
    else
      tourSeen(id, signedIn).then(
        (seen) => {
          if (live && !seen) timer = window.setTimeout(start, SETTLE_MS)
        },
        // Not known whether it is new: leave the reader alone.
        () => undefined,
      )
    return () => {
      live = false
      window.clearTimeout(timer)
    }
  }, [ready, running, asked, auth, signedIn, id, steps])

  // Leaving the screen ends the tour without counting it as seen.
  useEffect(() => () => useTour.setState({ running: null, asked: null }), [])

  const tell = useRef(onStep)
  useEffect(() => {
    tell.current = onStep
  })

  if (at === null) return null
  return (
    <TourCard
      steps={steps}
      at={at}
      onGo={setAt}
      onStep={(step) => tell.current?.(step)}
      onSeen={() => void markTourSeen(id, signedIn)}
      onEnd={() => {
        setAt(null)
        useTour.setState({ running: null })
        tell.current?.(null)
      }}
    />
  )
}

function TourCard({
  steps,
  at,
  onGo,
  onStep,
  onSeen,
  onEnd,
}: {
  steps: TourStep[]
  at: number
  onGo: (at: number) => void
  onStep: (step: string) => void
  /** The reader ended the tour: called once, at the press itself. */
  onSeen: () => void
  /** The card is gone from the screen. */
  onEnd: () => void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const card = useRef<HTMLDivElement>(null)
  const next = useRef<HTMLButtonElement>(null)
  const step = steps[at]
  const [shot, setShot] = useState<Shot>(() => shoot(steps, at))
  const [place, setPlace] = useState<{ left: number; top: number } | null>(null)

  useLayoutEffect(() => {
    const d = dialog.current
    if (d && !d.open) d.showModal()
    next.current?.focus()
  }, [])

  // The screen gets ready for the step, then the card follows what it points at: borders are
  // still being found, a phone turns, the page scrolls.
  const entered = useRef(onStep)
  useLayoutEffect(() => {
    entered.current(step.id)
    if (!step.still)
      for (const name of step.at)
        if (!findSeen(name))
          marked(name)[0]?.scrollIntoView?.({ block: 'nearest', behavior: 'instant' })
    let frame = 0
    let last = ''
    const follow = () => {
      const s = shoot(steps, at)
      const now = JSON.stringify(s)
      if (now !== last) {
        last = now
        setShot(s)
      }
      frame = requestAnimationFrame(follow)
    }
    follow()
    return () => cancelAnimationFrame(frame)
  }, [steps, step, at])

  useLayoutEffect(() => {
    const el = card.current
    if (!el) return
    // A button that went away with its step (Back, on the first one) had the focus.
    if (!el.contains(document.activeElement)) next.current?.focus()
    const rtl = getComputedStyle(document.documentElement).direction === 'rtl'
    const p = placeCard(shot.lit, el.getBoundingClientRect(), shot.view, rtl)
    setPlace((old) => (old?.left === p.left && old.top === p.top ? old : p))
  }, [shot, at])

  // Remembered at the press: the browser tells a moment later that the dialog has closed, and a
  // page that is reloaded or left in between would forget it.
  const seen = useRef(false)
  const remember = () => {
    if (seen.current) return
    seen.current = true
    onSeen()
  }
  const close = () => {
    remember()
    dialog.current?.close()
  }
  const go = (by: 1 | -1) => {
    const to = stepFrom(steps, at + by, by)
    if (to >= 0) onGo(to)
    else if (by === 1) close()
  }
  return (
    <dialog
      ref={dialog}
      {...{ [TOUR_DIALOG]: true }}
      data-testid="tour"
      aria-label={TOUR_TEXT.name}
      aria-describedby="tour-step"
      onCancel={remember}
      onClose={() => {
        remember()
        onEnd()
      }}
      className="fixed inset-0 m-0 h-dvh max-h-none w-screen max-w-none overflow-hidden bg-transparent p-0 text-ink backdrop:bg-transparent"
    >
      <svg aria-hidden="true" className="absolute inset-0 h-full w-full">
        {/* A mask, so that where two lit things meet both stay lit. */}
        <mask id="tour-lit">
          <rect width="100%" height="100%" fill="white" />
          {shot.lit.map((a, i) => (
            <rect
              key={i}
              x={a.left}
              y={a.top}
              width={a.right - a.left}
              height={a.bottom - a.top}
              rx="12"
              fill="black"
            />
          ))}
        </mask>
        <rect width="100%" height="100%" className="fill-black/55" mask="url(#tour-lit)" />
      </svg>
      {shot.lit.map((a, i) => (
        <span
          key={i}
          aria-hidden="true"
          data-testid="tour-lit"
          className="pointer-events-none absolute rounded-xl border-[3px] border-marker"
          style={{ left: a.left, top: a.top, width: a.right - a.left, height: a.bottom - a.top }}
        />
      ))}
      <div
        ref={card}
        data-testid="tour-card"
        className="absolute max-h-[calc(100dvh-1.5rem)] w-[22rem] max-w-[calc(100vw-1.5rem)] overflow-y-auto rounded-2xl border border-line bg-surface p-4 text-start shadow-float"
        style={place ?? { left: 0, top: 0, opacity: 0 }}
      >
        <div id="tour-step" aria-live="polite">
          <p className="text-xs font-semibold text-ink-faint">
            {TOUR_TEXT.count(shot.n, shot.total)}
          </p>
          <h2 className="mt-1 font-book text-lg leading-snug font-semibold">{step.title}</h2>
          <p className="mt-1 text-sm leading-relaxed text-ink-soft">{shot.text}</p>
          {at === 0 && <p className="mt-2 text-xs text-ink-faint">{TOUR_TEXT.again}</p>}
        </div>
        <div className="mt-3 flex items-center gap-2">
          <div className="me-auto">
            {shot.n < shot.total && (
              <button
                type="button"
                onClick={close}
                className="-ms-2 rounded-full px-3 py-2 text-sm font-medium text-ink-soft hover:bg-hover hover:text-ink"
              >
                {TOUR_TEXT.skip}
              </button>
            )}
          </div>
          {shot.n > 1 && (
            <button
              type="button"
              onClick={() => go(-1)}
              className="rounded-full border border-line px-4 py-2 text-sm font-medium hover:bg-hover"
            >
              {TOUR_TEXT.back}
            </button>
          )}
          <button
            ref={next}
            type="button"
            onClick={() => go(1)}
            className="rounded-full bg-primary px-4 py-2 text-sm font-semibold text-on-primary hover:bg-primary-hover"
          >
            {shot.n === shot.total ? TOUR_TEXT.done : TOUR_TEXT.next}
          </button>
        </div>
      </div>
    </dialog>
  )
}
