// SPDX-License-Identifier: GPL-3.0-or-later
// The streak, the daily goal and the badges (lib/study.ts): a summary at the top of the library,
// a line on the end-of-lesson card, and the badges sheet. Calm on purpose: it says what was done,
// never what was missed, and it can be hidden everywhere.
import { useEffect, useRef, useState } from 'react'
import {
  BADGES,
  badgeById,
  dayKey,
  GOALS,
  goalOf,
  isHidden,
  lastDays,
  lessonsOn,
  streakOf,
  type StudyRecord,
} from '../../lib/study'
import { useStudyRecord } from '../../hooks/useStudyRecord'
import { useCloseAway } from '../../hooks/useMenuClose'
import { useStudy } from '../../store/studyStore'
import { useAuth } from '../../lib/auth'

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`

/** "Mon 28 Dec", in the reader's language and calendar. */
function dateLabel(key: string, opts: Intl.DateTimeFormatOptions) {
  const [y, m, d] = key.split('-').map(Number)
  return new Date(y, m - 1, d, 12).toLocaleDateString(undefined, opts)
}

/** The badge's round mark; grey and dashed until it is earned. */
export function BadgeMedal({
  mark,
  earned,
  size = 'md',
}: {
  mark: string
  earned: boolean
  size?: 'sm' | 'md'
}) {
  // The chess pieces draw small in the book font, so they get a size more than numbers and signs.
  const piece = /[\u2654-\u265f]/.test(mark)
  const box =
    size === 'sm'
      ? `h-7 w-7 ${piece ? 'text-lg' : 'text-sm'}`
      : `h-11 w-11 ${piece ? 'text-3xl' : 'text-xl'}`
  return (
    <span
      aria-hidden="true"
      className={`flex shrink-0 items-center justify-center rounded-full font-book font-semibold ${box} ${
        earned
          ? 'border-2 border-amber-500 bg-amber-100 text-amber-900'
          : 'border-2 border-dashed border-line-strong bg-sunken text-ink-faint'
      }`}
    >
      {mark}
    </span>
  )
}

/** The last seven days as small squares, today last. */
function Week({ rec }: { rec: StudyRecord }) {
  const days = lastDays(rec, 7)
  const label = `Last 7 days: studied on ${plural(days.filter((d) => d.studied).length, 'day')}`
  return (
    <ol className="flex gap-1" aria-label={label} data-testid="study-week">
      {days.map((d, i) => (
        <li key={d.key} className="flex flex-col items-center gap-1">
          <span
            title={`${dateLabel(d.key, { weekday: 'long', day: 'numeric', month: 'long' })}${d.studied ? ': studied' : ''}`}
            className={`block h-5 w-5 rounded-md ${
              d.studied ? 'bg-green-600' : 'border border-line bg-sunken'
            } ${i === 6 ? 'ring-2 ring-line-strong ring-offset-1 ring-offset-surface' : ''}`}
          />
          <span className="text-[10px] leading-none text-ink-faint" aria-hidden="true">
            {dateLabel(d.key, { weekday: 'narrow' })}
          </span>
        </li>
      ))}
    </ol>
  )
}

function StreakText({ rec }: { rec: StudyRecord }) {
  const s = streakOf(rec)
  if (s.current > 0)
    return (
      <>
        <span className="font-book text-2xl font-semibold tabular-nums" data-testid="study-streak">
          {s.current}
        </span>{' '}
        <span className="text-sm text-ink-soft">
          {s.current === 1 ? 'day of study' : 'days in a row'}
          {s.best > s.current ? ` · best ${s.best}` : ''}
        </span>
      </>
    )
  return (
    <span className="text-sm text-ink-soft" data-testid="study-streak">
      {s.best > 0
        ? `Best streak: ${plural(s.best, 'day')}. A lesson today starts a new one.`
        : 'Play a lesson to its end to start a streak.'}
    </span>
  )
}

function GoalBar({ rec }: { rec: StudyRecord }) {
  const goal = goalOf(rec)
  const done = lessonsOn(rec)
  if (!goal)
    return (
      <p className="text-sm text-ink-soft" data-testid="study-goal">
        Today: {plural(done, 'lesson')}
      </p>
    )
  const met = done >= goal
  return (
    <div className="flex min-w-0 flex-col gap-1" data-testid="study-goal">
      <p className="text-sm">
        {met ? (
          <span className="font-medium">Today’s goal is done</span>
        ) : (
          <span className="text-ink-soft">Today’s goal</span>
        )}{' '}
        <span className="tabular-nums text-ink-soft">
          {Math.min(done, 99)} of {plural(goal, 'lesson')}
        </span>
      </p>
      <span
        role="progressbar"
        aria-label="Today’s goal"
        aria-valuenow={Math.min(done, goal)}
        aria-valuemin={0}
        aria-valuemax={goal}
        className="h-1.5 w-full max-w-44 overflow-hidden rounded-full bg-hover"
      >
        <span
          className="block h-full rounded-full bg-green-600 transition-[width] duration-300"
          style={{ width: `${Math.min(100, (done / goal) * 100)}%` }}
        />
      </span>
    </div>
  )
}

/** The daily goal's choices and "Hide", in a small menu. */
export function StudySettings({
  rec,
  align = 'end',
}: {
  rec: StudyRecord
  align?: 'start' | 'end'
}) {
  const [open, setOpen] = useState(false)
  const box = useRef<HTMLDivElement>(null)
  useCloseAway(box, open, () => setOpen(false))
  const signedIn = useAuth().status === 'signedIn'
  const goal = goalOf(rec)
  return (
    <div ref={box} className="relative">
      <button
        type="button"
        aria-expanded={open}
        aria-haspopup="true"
        onClick={() => setOpen(!open)}
        className="rounded-full px-3 py-1.5 text-sm font-medium text-ink-soft hover:bg-hover hover:text-ink"
      >
        Daily goal ▾
      </button>
      {open && (
        <div
          role="group"
          aria-label="Daily goal"
          className={`absolute top-full z-20 mt-1 w-64 rounded-xl border border-line bg-surface p-3 text-sm shadow-float ${
            align === 'end' ? 'right-0' : 'left-0'
          }`}
        >
          <fieldset>
            <legend className="mb-2 font-medium">Lessons a day</legend>
            <div className="flex flex-wrap gap-1.5">
              {[...GOALS, 0].map((g) => (
                <label
                  key={g}
                  className="cursor-pointer rounded-full border border-line px-3 py-1 hover:bg-hover has-[:checked]:border-line-strong has-[:checked]:bg-hover has-[:checked]:font-semibold"
                >
                  <input
                    type="radio"
                    name="study-goal"
                    className="sr-only"
                    checked={goal === g}
                    onChange={() => void useStudy.getState().changePrefs({ goal: g })}
                  />
                  {g || 'No goal'}
                </label>
              ))}
            </div>
          </fieldset>
          <p className="mt-2 text-xs text-ink-soft">
            Days follow this device’s clock. A day with no lesson just isn’t counted.
          </p>
          <button
            type="button"
            onClick={() => {
              setOpen(false)
              void useStudy.getState().changePrefs({ hidden: true })
            }}
            className="mt-3 w-full rounded-full border border-line px-3 py-1.5 font-medium hover:bg-hover"
          >
            Hide streak, goal and badges
          </button>
          <p className="mt-1 text-xs text-ink-soft">
            {signedIn
              ? 'They come back from Account, Study record.'
              : 'They come back from Account, Study record, once you have an account.'}
          </p>
        </div>
      )}
    </div>
  )
}

/** Every badge: the ones earned with their date, the rest with how to earn them. */
export function BadgesDialog({
  rec,
  open,
  onClose,
}: {
  rec: StudyRecord
  open: boolean
  onClose: () => void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const d = dialog.current
    if (!d) return
    if (open && !d.open) d.showModal()
    if (!open && d.open) d.close()
  }, [open])
  const earned = BADGES.filter((b) => rec.badges[b.id])
  return (
    <dialog
      ref={dialog}
      aria-labelledby="badges-title"
      onClose={onClose}
      onClick={(e) => e.target === dialog.current && onClose()}
      data-testid="badges-dialog"
      className="m-auto max-h-[min(40rem,calc(100dvh-2rem))] w-[min(30rem,calc(100vw-2rem))] rounded-2xl border border-line bg-surface p-0 text-ink shadow-float backdrop:bg-black/40"
    >
      <div className="p-5">
        <div className="mb-1 flex items-center">
          <h2 id="badges-title" className="me-auto font-book text-xl font-semibold">
            Badges
          </h2>
          <button
            onClick={onClose}
            aria-label="Close"
            className="flex h-9 w-9 items-center justify-center rounded-full text-lg text-ink-soft hover:bg-hover"
          >
            ✕
          </button>
        </div>
        <p className="mb-4 text-sm text-ink-soft">
          {earned.length} of {BADGES.length}, each for something you did while studying.
        </p>
        <ul className="grid gap-2">
          {BADGES.map((b) => {
            const at = rec.badges[b.id]
            return (
              <li
                key={b.id}
                data-testid={`badge-${b.id}`}
                data-earned={at ? 'yes' : 'no'}
                className="flex items-center gap-3 rounded-xl border border-line-soft px-3 py-2"
              >
                <BadgeMedal mark={b.mark} earned={!!at} />
                <div className="min-w-0">
                  <p className={`font-semibold ${at ? '' : 'text-ink-soft'}`}>{b.name}</p>
                  <p className="text-sm text-ink-soft">
                    {b.how}
                    {at &&
                      ` Earned ${dateLabel(at, { day: 'numeric', month: 'short', year: 'numeric' })}.`}
                  </p>
                </div>
              </li>
            )
          })}
        </ul>
      </div>
    </dialog>
  )
}

/** At the top of the library: streak, the week, today's goal, badges, and the settings.
 * `quiet`: only once there is something to show (a free book's page, also signed out). */
export function StudySummary({
  quiet = false,
  className = 'mb-5',
}: {
  quiet?: boolean
  className?: string
}) {
  const rec = useStudyRecord()
  const [badges, setBadges] = useState(false)
  if (!rec || isHidden(rec)) return null
  if (quiet && !Object.keys(rec.days).length && !Object.keys(rec.badges).length) return null
  const earned = BADGES.filter((b) => rec.badges[b.id])
  const recent = [...earned].sort((a, b) => (rec.badges[a.id] < rec.badges[b.id] ? 1 : -1))
  return (
    <section
      aria-label="Your study"
      data-testid="study-summary"
      className={`${className} flex flex-wrap items-center gap-x-6 gap-y-3 rounded-xl border border-line bg-surface px-4 py-3`}
    >
      <div className="flex min-w-0 items-baseline gap-1">
        <StreakText rec={rec} />
      </div>
      <Week rec={rec} />
      <GoalBar rec={rec} />
      <div className="ms-auto flex items-center gap-1">
        <button
          type="button"
          onClick={() => setBadges(true)}
          data-testid="open-badges"
          className="flex items-center gap-2 rounded-full px-2 py-1 text-sm font-medium hover:bg-hover"
        >
          <span className="flex -space-x-2">
            {(recent.length ? recent.slice(0, 3) : [BADGES[0]]).map((b) => (
              <BadgeMedal key={b.id} mark={b.mark} earned={!!rec.badges[b.id]} size="sm" />
            ))}
          </span>
          {earned.length} of {BADGES.length} badges
        </button>
        <StudySettings rec={rec} />
      </div>
      <BadgesDialog rec={rec} open={badges} onClose={() => setBadges(false)} />
    </section>
  )
}

/** On the end-of-lesson card: today's count, the streak, and any badge this lesson earned. */
export function StudyEndLine({ lessonId }: { lessonId: string }) {
  const rec = useStudyRecord()
  const latest = useStudy((s) => s.fresh)
  const fresh = latest?.lessonId === lessonId ? latest.ids : []
  const [badges, setBadges] = useState(false)
  if (!rec || isHidden(rec)) return null
  // Until this lesson is in the record (a moment after the end), say nothing rather than a
  // count that is one short.
  const today = rec.days[dayKey()]
  if (!today?.lessons.includes(lessonId) && !fresh.length) return null
  const goal = goalOf(rec)
  const done = lessonsOn(rec)
  const s = streakOf(rec)
  const parts = [
    goal
      ? done >= goal
        ? `Today’s goal is done: ${done} of ${plural(goal, 'lesson')}.`
        : `Today: ${done} of ${plural(goal, 'lesson')}.`
      : `Today: ${plural(done, 'lesson')}.`,
    s.current > 1 ? `${s.current} days in a row.` : '',
  ].filter(Boolean)
  return (
    <div data-testid="study-end-line" className="flex flex-col gap-1.5">
      <p className="text-ink-soft">{parts.join(' ')}</p>
      {fresh.map((id) => {
        const b = badgeById(id)
        if (!b) return null
        return (
          <button
            key={id}
            type="button"
            onClick={() => setBadges(true)}
            data-testid="new-badge"
            className="flex items-center gap-2 self-start rounded-full border border-amber-300 bg-amber-50 py-1 ps-1 pe-3 text-start text-amber-950 hover:bg-amber-100"
          >
            <BadgeMedal mark={b.mark} earned size="sm" />
            <span>
              New badge: <strong>{b.name}</strong>
            </span>
          </button>
        )
      })}
      <BadgesDialog rec={rec} open={badges} onClose={() => setBadges(false)} />
    </div>
  )
}
