// SPDX-License-Identifier: GPL-3.0-or-later
// The parts of the import flow (PRD §22.3, §24.4): position review, progress and errors.
// The review page shows them for photos and for lessons cut out of a PDF alike.
import type { ReactNode } from 'react'
import { ERROR_HELP, type JobError, type JobStep } from '../../lib/api'
import type { ImportPhase } from '../../lib/importFlow'
import { buildFen, START_POSITION, type EditorPosition } from '../../lib/boardEdit'
import { BoardEditor } from '../editor/BoardEditor'
import { BoardPhoto } from './BoardPhoto'
import { freeLessonsText, startWords } from '../../lib/billing'
import { useLocks, type Locks } from '../../lib/paywall'
import { LessonCostMark } from '../billing/LessonCost'

export const BUTTON =
  'rounded-full border border-line bg-surface px-4 py-2 text-sm font-medium whitespace-nowrap hover:border-line-strong hover:bg-hover'
export const PRIMARY_BUTTON =
  'rounded-full bg-primary font-semibold px-4 py-2 text-on-primary hover:bg-primary-hover'

// The board is read and reviewed first, so the job only reads the text.
const STEPS: { step: JobStep; label: string }[] = [
  { step: 'layout', label: 'Finding the text' },
  { step: 'text', label: 'Reading the text' },
  { step: 'tree', label: 'Building the move tree' },
]

/** Without the plan: how many free lessons are left to make. */
function FreeLessonsLeft({ locks }: { locks: Locks }) {
  if (locks.freeLeft === null) return null
  return (
    <p className="mb-3 text-sm text-ink-soft" data-testid="free-lessons-left">
      {locks.freeLeft > 0
        ? `Reading the text makes a lesson: you have ${freeLessonsText(locks.freeLeft)} left. Explore and Play vs computer are always free.`
        : `You’ve used your free lessons. Explore and Play vs computer are always free; ${startWords(locks.access)} to make more lessons.`}
    </p>
  )
}

/** The part of the page inside the border has no board: the text can still
 * be read, from the starting position or from one the user sets up. */
export function NoBoardNotice({
  move1,
  onReadText,
  onSetUp,
}: {
  /** The text starts with move 1: nothing is missing. */
  move1?: boolean
  onReadText: (fen: string) => void
  onSetUp: () => void
}) {
  const locks = useLocks()
  return (
    <section aria-label={move1 ? 'Where the game starts' : 'No board found'} className="mt-6">
      <div
        role="alert"
        className="mb-4 rounded-md border-l-4 border-marker bg-surface px-4 py-3 shadow-lift"
      >
        <h2 className="font-semibold">
          {move1 ? 'This game starts from move 1' : 'We couldn’t find a board in this selection'}
        </h2>
        <p className="mt-1 text-ink-soft">
          {move1
            ? 'There is no diagram to check first. Read it from the normal starting position, or set up another one. '
            : 'You can still read its text. Start from the normal starting position, or set up the position the text is about. '}
          Moves that don’t fit the board are marked for you to check.
        </p>
      </div>
      <FreeLessonsLeft locks={locks} />
      <div className="flex flex-wrap gap-2">
        <button
          onClick={() => onReadText(buildFen(START_POSITION))}
          className={`inline-flex items-center ${PRIMARY_BUTTON}`}
        >
          Read from the starting position
          <LessonCostMark cost={{ locked: locks.lessons, left: locks.freeLeft }} tone="onPrimary" />
        </button>
        <button className={BUTTON} onClick={onSetUp}>
          Set up the board by hand
        </button>
      </div>
    </section>
  )
}

export function ReviewStep({
  phase,
  preview,
  positionOnly,
  onEdit,
  onReadText,
  onOpen,
  onSolve,
  more,
}: {
  phase: Extract<ImportPhase, { kind: 'review' }>
  preview: string
  positionOnly?: boolean
  /** A puzzle: the board opens to be solved. */
  onSolve?: (fen: string) => void
  /** Shown under the photo: where the lesson's text goes on. */
  more?: ReactNode
  onEdit: (p: EditorPosition) => void
  onReadText: (fen: string) => void
  onOpen: (fen: string, mode: 'explore' | 'play') => void
}) {
  // Without the plan: how many free lessons are left, and a lock once they're used.
  const locks = useLocks()
  const cost = { locked: locks.lessons, left: locks.freeLeft }
  const title = phase.read ? 'Check the board' : 'Set up the board'
  return (
    <section aria-label={title} className="mt-4">
      <h2 className="font-book text-xl font-semibold">{title}</h2>
      <p className="mb-3 text-ink-soft">
        {phase.read
          ? `Compare it with the ${positionOnly ? 'page' : 'photo'} and fix anything that was misread${phase.sideKnown ? '' : ', including who is to move'}.`
          : 'Set up the position the text starts from, and who is to move.'}
        {positionOnly
          ? ''
          : ' The moves in the text are read from this position. If they show it’s the other side’s move, we switch it.'}
      </p>
      {phase.unread && (
        <div
          role="alert"
          className="mb-4 rounded-md border-l-4 border-marker bg-surface px-4 py-3 shadow-lift"
        >
          <p className="font-semibold">We couldn’t read the board in this picture</p>
          <p className="mt-1 text-ink-soft">
            Please set it up by hand. The board below starts from the normal starting position.
          </p>
        </div>
      )}
      <FreeLessonsLeft locks={locks} />
      <BoardEditor
        value={phase.position}
        unsure={phase.unsure}
        onChange={onEdit}
        readPosition={phase.read}
        extra={
          <>
            <BoardPhoto src={preview} box={phase.boardBox} />
            {more}
          </>
        }
        actions={(fen) =>
          onSolve ? (
            <>
              <button onClick={() => onSolve(fen)} className={PRIMARY_BUTTON}>
                Solve this puzzle
              </button>
              <button className={BUTTON} onClick={() => onOpen(fen, 'explore')}>
                Open in Explore
              </button>
            </>
          ) : positionOnly ? (
            <>
              <button onClick={() => onOpen(fen, 'explore')} className={PRIMARY_BUTTON}>
                Open in Explore
              </button>
              <button className={BUTTON} onClick={() => onOpen(fen, 'play')}>
                Play vs computer
              </button>
              <button
                className={`inline-flex items-center ${BUTTON}`}
                onClick={() => onReadText(fen)}
              >
                Read the text too
                <LessonCostMark cost={cost} />
              </button>
            </>
          ) : (
            <>
              <button
                onClick={() => onReadText(fen)}
                className={`inline-flex items-center ${PRIMARY_BUTTON}`}
              >
                Looks right, read the text
                <LessonCostMark cost={cost} tone="onPrimary" />
              </button>
              <button className={BUTTON} onClick={() => onOpen(fen, 'explore')}>
                Just explore it
              </button>
              <button className={BUTTON} onClick={() => onOpen(fen, 'play')}>
                Play vs computer
              </button>
            </>
          )
        }
      />
    </section>
  )
}

export function ImportProgress({ step, onCancel }: { step: JobStep | null; onCancel: () => void }) {
  const current = STEPS.findIndex((x) => x.step === step)
  return (
    <div
      className="mt-6 rounded-2xl border border-line bg-surface p-6 shadow-lift"
      aria-live="polite"
    >
      <ol className="space-y-2">
        {STEPS.map((s, i) => {
          const state = i < current ? 'done' : i === current ? 'now' : 'todo'
          return (
            <li
              key={s.step}
              className={state === 'todo' ? 'text-ink-faint' : 'text-ink'}
              aria-current={state === 'now' ? 'step' : undefined}
            >
              {state === 'done' ? '✓' : state === 'now' ? '…' : '○'} {s.label}
            </li>
          )
        })}
      </ol>
      <p className="mt-3 text-sm text-ink-faint">This can take up to a minute.</p>
      <button className={`${BUTTON} mt-4`} onClick={onCancel}>
        Cancel
      </button>
    </div>
  )
}

export function ImportError({
  error,
  startFen,
  onRetry,
  onSetUp,
  onOpen,
}: {
  error: JobError
  startFen?: string
  onRetry: () => void
  onSetUp: () => void
  onOpen: (fen: string) => void
}) {
  return (
    <div role="alert" className="mt-6 rounded-2xl border border-red-200 bg-red-50 p-4">
      <p className="font-semibold text-red-900">{error.message}</p>
      {ERROR_HELP[error.code] && (
        <p className="mt-1 text-sm text-red-900">{ERROR_HELP[error.code]}</p>
      )}
      {(error.detail.line || error.detail.sentence) && (
        <dl className="mt-2 text-sm text-red-950">
          {error.detail.line && (
            <>
              <dt className="font-semibold">Line</dt>
              <dd className="font-mono">{error.detail.line}</dd>
            </>
          )}
          {error.detail.sentence && (
            <>
              <dt className="font-semibold">Text</dt>
              <dd>{error.detail.sentence}</dd>
            </>
          )}
        </dl>
      )}
      <div className="mt-3 flex flex-wrap gap-2">
        <button className={BUTTON} onClick={onRetry}>
          Try again
        </button>
        {startFen ? (
          <button className={BUTTON} onClick={() => onOpen(startFen)}>
            Open the board in Explore
          </button>
        ) : (
          <button className={BUTTON} onClick={onSetUp}>
            Set up the board by hand
          </button>
        )}
      </div>
    </div>
  )
}
