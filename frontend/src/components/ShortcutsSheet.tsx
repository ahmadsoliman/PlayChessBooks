// SPDX-License-Identifier: GPL-3.0-or-later
import { useEffect, useRef, useSyncExternalStore } from 'react'
import { TIPS, TOUR_TEXT, type TourId } from '../content/tours'
import { setMovePreviewOn, useMovePreviewOn } from '../lib/movePreview'
import { onSoundChange, setSoundOn, soundOn } from '../lib/sound'
import { useShortcutsSheet } from '../store/shortcutsSheet'
import { useTour } from '../store/tourStore'

const LESSON_KEYS: [string, string][] = [
  ['← →', 'Previous / next move'],
  ['↑', 'Back to where the line split'],
  ['↓', 'Into the side line'],
  ['Home  End', 'Start / end of the line'],
  ['H', 'Hint in Guess the move (press again to show the move)'],
  ['F', 'Flip the board'],
  ['E', 'Engine on / off'],
  ['?', 'This list'],
]

const BOOK_KEYS: [string, string][] = [
  ['Enter', 'Save the new size of a border'],
  ['Esc', 'Close a menu, or keep the border’s old size'],
  ['?', 'This list'],
]

/**
 * The "?" sheet of the lesson screen and the book viewer: the screen's tour, its keys and what
 * else is good to know there. On a lesson also the sound and hover board switches.
 */
export function ShortcutsSheet({
  screen,
  onTour,
}: {
  screen: 'lesson' | 'book'
  /** Before the screen's tour starts: bring up what it is about. Null: no tour here. */
  onTour?: (() => void) | null
}) {
  const lesson = screen === 'lesson'
  const tour: TourId = lesson ? 'study' : 'book'
  const open = useShortcutsSheet((s) => s.open)
  const setOpen = useShortcutsSheet((s) => s.setOpen)
  const sound = useSyncExternalStore(onSoundChange, soundOn, () => true)
  const preview = useMovePreviewOn()
  const dialog = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const d = dialog.current
    if (!d) return
    if (open && !d.open) d.showModal()
    if (!open && d.open) d.close()
  }, [open])
  return (
    <dialog
      ref={dialog}
      aria-label={lesson ? 'Keyboard shortcuts' : 'Help'}
      onClose={() => setOpen(false)}
      onClick={(e) => e.target === dialog.current && setOpen(false)}
      className="m-auto w-[min(26rem,calc(100vw-2rem))] rounded-2xl border border-line bg-surface p-0 text-ink shadow-float backdrop:bg-black/40"
    >
      <div className="p-5">
        <div className="mb-3 flex items-center">
          <h2 className="me-auto font-book text-xl font-semibold">
            {lesson ? 'Keyboard shortcuts' : 'Help'}
          </h2>
          <button
            onClick={() => setOpen(false)}
            aria-label="Close"
            className="flex h-9 w-9 items-center justify-center rounded-full text-lg text-ink-soft hover:bg-hover"
          >
            ✕
          </button>
        </div>
        {onTour !== null && (
          <button
            onClick={() => {
              setOpen(false)
              onTour?.()
              useTour.getState().ask(tour)
            }}
            className="mb-4 w-full rounded-full bg-primary px-4 py-2 text-sm font-semibold text-on-primary hover:bg-primary-hover"
          >
            {TOUR_TEXT.start}
          </button>
        )}
        <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-sm">
          {(lesson ? LESSON_KEYS : BOOK_KEYS).map(([k, what]) => (
            <div key={k} className="contents">
              <dt>
                {k.split('  ').map((part) => (
                  <kbd
                    key={part}
                    className="mr-1 inline-block min-w-7 rounded-md border border-line-strong bg-sunken px-1.5 py-0.5 text-center font-sans text-xs font-semibold"
                  >
                    {part}
                  </kbd>
                ))}
              </dt>
              <dd className="text-ink-soft">{what}</dd>
            </div>
          ))}
        </dl>
        {lesson && (
          <p className="mt-3 text-xs text-ink-faint">
            On a phone, swipe left or right under the board to step.
          </p>
        )}
        {lesson && (
          <>
            <label className="mt-4 flex items-center gap-2 border-t border-line pt-4 text-sm font-medium">
              <input
                type="checkbox"
                checked={sound}
                onChange={(e) => setSoundOn(e.target.checked)}
                className="h-4 w-4 accent-marker"
              />
              Move sounds
            </label>
            {/* Touch screens have no hover, so the switch would do nothing there. */}
            <label className="mt-3 flex items-center gap-2 text-sm font-medium [@media(any-hover:none)]:hidden">
              <input
                type="checkbox"
                checked={preview}
                onChange={(e) => setMovePreviewOn(e.target.checked)}
                className="h-4 w-4 accent-marker"
              />
              Show a small board when hovering a move
            </label>
          </>
        )}
        <h3 className="mt-4 border-t border-line pt-4 text-sm font-semibold">{TOUR_TEXT.more}</h3>
        <ul className="mt-2 list-disc space-y-1.5 ps-5 text-sm text-ink-soft">
          {TIPS[tour].map((tip) => (
            <li key={tip}>{tip}</li>
          ))}
        </ul>
      </div>
    </dialog>
  )
}
