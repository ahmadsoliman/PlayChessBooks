// SPDX-License-Identifier: GPL-3.0-or-later
// The study record behind the streak, the daily goal and the badges. Days are the reader's own
// calendar days, in the time zone of the device they study on. One account setting (`study`)
// holds it, so it follows the reader to every device; a copy in this browser keeps it working
// offline and is merged back when the account can be reached. Without an account the record
// stays in this browser only, and moves into the account at the first sign-in.
import { getAuth } from './auth'
import { repo } from './repo'

export interface StudyDay {
  /** Lessons played to the end that day, each once. */
  lessons: string[]
  /** Guess the move: moves found on the first try (a lesson counts once a day). */
  found: number
  /** Rounds of Retry mistakes played through. */
  retries: number
}

export interface StudyPrefs {
  /** Lessons a day; 0 is no goal. */
  goal: number
  /** Streak, goal and badges are hidden everywhere (still recorded). */
  hidden: boolean
  /** When they were last changed, so the newer choice wins between devices. */
  at: string
}

export interface StudyRecord {
  v: 1
  /** By local date, YYYY-MM-DD. */
  days: Record<string, StudyDay>
  /** Badge id → the local date it was earned. */
  badges: Record<string, string>
  prefs?: StudyPrefs
  /** The local date the record was last cleared: a copy that doesn't know of it yet (another
   * device) brings back nothing from that day or before. */
  cleared?: string
}

export const GOALS = [1, 2, 3, 5] as const
export const DEFAULT_GOAL = 1
const KEY = 'study'
/** A day keeps this many lesson ids at most; more add nothing to a goal or a badge. */
const MAX_DAY_LESSONS = 40

export const emptyRecord = (): StudyRecord => ({ v: 1, days: {}, badges: {} })

// ---- Dates, in the device's time zone ----

/** The local calendar date of `d`, as YYYY-MM-DD. */
export function dayKey(d: Date = new Date()): string {
  const p = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`
}

/** The date `n` days before (negative: after) `key`. Noon, so a clock change can't skip a day. */
export function addDays(key: string, n: number): string {
  const [y, m, d] = key.split('-').map(Number)
  return dayKey(new Date(y, m - 1, d - n, 12))
}

// ---- Reading the record ----

const studied = (day?: StudyDay) => !!day && (day.lessons.length > 0 || day.retries > 0)

export interface Streak {
  /** Days in a row up to today, or up to yesterday while today has nothing yet. */
  current: number
  best: number
  today: boolean
}

export function streakOf(rec: StudyRecord, today = dayKey()): Streak {
  const has = (k: string) => studied(rec.days[k])
  const isToday = has(today)
  let current = 0
  for (let k = isToday ? today : addDays(today, 1); has(k); k = addDays(k, 1)) current++
  // The longest run anywhere in the record.
  let best = 0
  for (const k of Object.keys(rec.days)) {
    if (!has(k) || has(addDays(k, 1))) continue // only from the first day of each run
    let run = 0
    for (let d = k; has(d); d = addDays(d, -1)) run++
    best = Math.max(best, run)
  }
  return { current, best: Math.max(best, current), today: isToday }
}

/** Lessons studied on `day`, for the daily goal. */
export const lessonsOn = (rec: StudyRecord, day = dayKey()) => rec.days[day]?.lessons.length ?? 0

export const goalOf = (rec: StudyRecord) => rec.prefs?.goal ?? DEFAULT_GOAL
export const isHidden = (rec: StudyRecord) => !!rec.prefs?.hidden

/** The last `n` days, oldest first, and whether each had study. */
export function lastDays(rec: StudyRecord, n = 7, today = dayKey()) {
  return Array.from({ length: n }, (_, i) => {
    const key = addDays(today, n - 1 - i)
    return { key, studied: studied(rec.days[key]) }
  })
}

export interface Totals {
  /** Different lessons played to the end, ever. */
  lessons: number
  found: number
  retries: number
}

export function totalsOf(rec: StudyRecord): Totals {
  const ids = new Set<string>()
  let found = 0
  let retries = 0
  for (const day of Object.values(rec.days)) {
    day.lessons.forEach((id) => ids.add(id))
    found += day.found
    retries += day.retries
  }
  return { lessons: ids.size, found, retries }
}

// ---- Badges ----

export interface Badge {
  id: string
  name: string
  /** How it is earned, as a sentence. */
  how: string
  /** A short mark for its medal. */
  mark: string
  /** Earned from the record alone; the others are given when what they ask for happens. */
  test?: (t: Totals, s: Streak) => boolean
}

export const BADGES: Badge[] = [
  {
    id: 'first-lesson',
    name: 'First lesson',
    how: 'Play a lesson through to its end.',
    mark: '♙',
    test: (t) => t.lessons >= 1,
  },
  {
    id: 'ten-lessons',
    name: 'Ten lessons',
    how: 'Play 10 different lessons to the end.',
    mark: '♘',
    test: (t) => t.lessons >= 10,
  },
  {
    id: 'fifty-lessons',
    name: 'Fifty lessons',
    how: 'Play 50 different lessons to the end.',
    mark: '♖',
    test: (t) => t.lessons >= 50,
  },
  {
    id: 'sharp-eye',
    name: 'Sharp eye',
    how: 'With Guess the move on, find every move on the first try in a lesson that asks 5 or more.',
    mark: '♗',
  },
  {
    id: 'hundred-found',
    name: 'A hundred moves',
    how: 'Find 100 moves on the first try with Guess the move.',
    mark: '♕',
    test: (t) => t.found >= 100,
  },
  {
    id: 'second-chance',
    name: 'Second chance',
    how: 'Play a round of Retry mistakes through to the last move.',
    mark: '↺',
    test: (t) => t.retries >= 1,
  },
  {
    id: 'chapter',
    name: 'Chapter done',
    how: 'Finish every lesson in one of your groups, or in a chapter of a free book.',
    mark: '§',
  },
  {
    id: 'free-book',
    name: 'Whole book',
    how: 'Finish every lesson of a free book.',
    mark: '♔',
  },
  {
    id: 'streak-3',
    name: 'Three days',
    how: 'Study on 3 days in a row.',
    mark: '3',
    test: (_t, s) => s.best >= 3,
  },
  {
    id: 'streak-7',
    name: 'A week',
    how: 'Study on 7 days in a row.',
    mark: '7',
    test: (_t, s) => s.best >= 7,
  },
  {
    id: 'streak-30',
    name: 'A month',
    how: 'Study on 30 days in a row.',
    mark: '30',
    test: (_t, s) => s.best >= 30,
  },
]

export const badgeById = (id: string) => BADGES.find((b) => b.id === id)

/** Adds the badges the record now earns; returns the new ones' ids. */
function award(rec: StudyRecord, today: string, given: string[] = []): string[] {
  const t = totalsOf(rec)
  const s = streakOf(rec, today)
  const fresh: string[] = []
  for (const b of BADGES) {
    if (rec.badges[b.id]) continue
    if (given.includes(b.id) || b.test?.(t, s)) {
      rec.badges[b.id] = today
      fresh.push(b.id)
    }
  }
  return fresh
}

// ---- Merging two copies (two devices, or this browser and the account) ----

function cleanDay(v: unknown): StudyDay | null {
  if (!v || typeof v !== 'object') return null
  const d = v as Partial<StudyDay>
  return {
    lessons: Array.isArray(d.lessons) ? d.lessons.filter((x) => typeof x === 'string') : [],
    found: Number.isFinite(d.found) ? Math.max(0, Number(d.found)) : 0,
    retries: Number.isFinite(d.retries) ? Math.max(0, Number(d.retries)) : 0,
  }
}

/** A record read from storage, with anything malformed left out. */
export function cleanRecord(v: unknown): StudyRecord {
  const out = emptyRecord()
  if (!v || typeof v !== 'object' || Array.isArray(v)) return out
  const r = v as Partial<StudyRecord>
  for (const [k, d] of Object.entries(r.days ?? {})) {
    const day = /^\d{4}-\d{2}-\d{2}$/.test(k) && cleanDay(d)
    if (day) out.days[k] = day
  }
  for (const [id, at] of Object.entries(r.badges ?? {}))
    if (badgeById(id) && typeof at === 'string') out.badges[id] = at
  const p = r.prefs
  if (p && typeof p === 'object')
    out.prefs = {
      goal: [0, ...GOALS].includes(p.goal as never) ? p.goal : DEFAULT_GOAL,
      hidden: !!p.hidden,
      at: typeof p.at === 'string' ? p.at : '',
    }
  if (typeof r.cleared === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(r.cleared))
    out.cleared = r.cleared
  return out
}

/** What a copy that hasn't seen the latest clear still holds after it. */
function afterClear(rec: StudyRecord, cleared: string | undefined): StudyRecord {
  if (!cleared || (rec.cleared ?? '') >= cleared) return rec
  const keep = <T>(o: Record<string, T>, date: (k: string, v: T) => string) =>
    Object.fromEntries(Object.entries(o).filter(([k, v]) => date(k, v) > cleared))
  return {
    ...rec,
    days: keep(rec.days, (k) => k),
    badges: keep(rec.badges, (_k, at) => at),
  }
}

/** Both copies in one: every day and badge of either. A day's counts take the larger, since
 * both copies may hold the same lessons; the newer settings win. */
export function mergeRecords(first: StudyRecord, second: StudyRecord): StudyRecord {
  const cleared = [first.cleared, second.cleared].filter(Boolean).sort().pop()
  const a = afterClear(first, cleared)
  const b = afterClear(second, cleared)
  const out: StudyRecord = { ...emptyRecord(), ...(cleared ? { cleared } : {}) }
  for (const k of new Set([...Object.keys(a.days), ...Object.keys(b.days)])) {
    const x = a.days[k]
    const y = b.days[k]
    out.days[k] =
      x && y
        ? {
            lessons: [...new Set([...x.lessons, ...y.lessons])].slice(0, MAX_DAY_LESSONS),
            found: Math.max(x.found, y.found),
            retries: Math.max(x.retries, y.retries),
          }
        : { ...(x ?? y)!, lessons: [...(x ?? y)!.lessons] }
  }
  for (const [id, at] of [...Object.entries(a.badges), ...Object.entries(b.badges)])
    if (!out.badges[id] || at < out.badges[id]) out.badges[id] = at
  const p = [a.prefs, b.prefs].filter(Boolean).sort((x, y) => (x!.at < y!.at ? 1 : -1))[0]
  if (p) out.prefs = { ...p }
  return out
}

const same = (a: StudyRecord, b: StudyRecord) => JSON.stringify(a) === JSON.stringify(b)

// ---- Where it is kept ----

const GUEST = 'guest'
const localKey = (who: string) => `pcb-study:${who}`
const who = () => {
  const a = getAuth()
  return a.status === 'signedIn' ? a.account.id : GUEST
}

function readLocal(owner: string): StudyRecord | null {
  try {
    const raw = localStorage.getItem(localKey(owner))
    return raw ? cleanRecord(JSON.parse(raw)) : null
  } catch {
    return null
  }
}

function writeLocal(owner: string, rec: StudyRecord) {
  try {
    localStorage.setItem(localKey(owner), JSON.stringify(rec))
  } catch {
    // A full or blocked storage: the account copy still has it.
  }
}

/** On sign-out: this browser's copy of the account's record goes with the offline library. */
export function dropLocalStudy(owner: string) {
  try {
    localStorage.removeItem(localKey(owner))
  } catch {
    // nothing to remove
  }
}

const listeners = new Set<(rec: StudyRecord) => void>()
/** Calls `fn` with the record each time it changes here. Returns a function that stops it. */
export function onStudyChange(fn: (rec: StudyRecord) => void): () => void {
  listeners.add(fn)
  return () => listeners.delete(fn)
}

/** The account's record merged with this browser's (and a guest record from before signing in,
 * which then moves into the account). Offline, this browser's copy. */
async function sync(): Promise<StudyRecord> {
  const owner = who()
  let local = readLocal(owner) ?? emptyRecord()
  if (owner === GUEST) return local
  const guest = readLocal(GUEST)
  if (guest) local = mergeRecords(local, guest)
  let cloud: StudyRecord | null = null
  try {
    cloud = cleanRecord(await repo().getSetting<unknown>(KEY))
  } catch {
    // offline or signed out meanwhile: keep the browser's copy
  }
  const rec = cloud ? mergeRecords(local, cloud) : local
  writeLocal(owner, rec)
  if (guest) dropLocalStudy(GUEST)
  if (cloud && !same(rec, cloud)) await push(rec)
  return rec
}

async function push(rec: StudyRecord) {
  try {
    await repo().putSettings([{ key: KEY, value: rec }])
  } catch {
    // Offline: the browser's copy is merged in at the next sync.
  }
}

// One change at a time, as in lib/progress.ts.
let queue: Promise<unknown> = Promise.resolve()
function serial<T>(fn: () => Promise<T>): Promise<T> {
  const next = queue.then(fn)
  queue = next.catch(() => undefined)
  return next
}

export const loadStudy = () => serial(sync)

/** Applies `fn` to the merged record, keeps it here and in the account, and tells listeners. */
function change<T>(fn: (rec: StudyRecord) => T): Promise<{ rec: StudyRecord; result: T }> {
  return serial(async () => {
    const owner = who()
    const rec = await sync()
    const result = fn(rec)
    writeLocal(owner, rec)
    if (owner !== GUEST) await push(rec)
    listeners.forEach((l) => l(rec))
    return { rec, result }
  })
}

// ---- What study adds ----

function today(rec: StudyRecord, key: string): StudyDay {
  return (rec.days[key] ??= { lessons: [], found: 0, retries: 0 })
}

export interface LessonEnd {
  lessonId: string
  /** The Guess the move score of this run, when guessing was on. */
  score?: { found: number; asked: number } | null
  /** Badges that what just happened gives (a finished chapter, a whole book). */
  given?: string[]
}

/** A lesson was played to the end of its main line. Returns the badges it earned now. */
export async function recordLessonEnd(end: LessonEnd, now = new Date()): Promise<string[]> {
  const key = dayKey(now)
  const { result } = await change((rec) => {
    const day = today(rec, key)
    const first = !day.lessons.includes(end.lessonId)
    if (first && day.lessons.length < MAX_DAY_LESSONS) day.lessons.push(end.lessonId)
    const s = end.score
    if (first && s) day.found += s.found
    const given = [...(end.given ?? [])]
    if (s && s.asked >= 5 && s.found === s.asked) given.push('sharp-eye')
    return award(rec, key, given)
  })
  return result
}

/** A round of Retry mistakes was played to its last move. */
export async function recordRetryDone(now = new Date()): Promise<string[]> {
  const key = dayKey(now)
  const { result } = await change((rec) => {
    today(rec, key).retries++
    return award(rec, key)
  })
  return result
}

/** The goal or hiding. Kept in this browser at once (and shown), so leaving the page right
 * away loses nothing; the account gets it a moment later, or at the next sync. */
export async function setStudyPrefs(p: Partial<Omit<StudyPrefs, 'at'>>): Promise<StudyRecord> {
  const owner = who()
  const at = new Date().toISOString()
  const next = (r: StudyRecord): StudyPrefs => ({
    goal: p.goal ?? goalOf(r),
    hidden: p.hidden ?? isHidden(r),
    at,
  })
  const local = readLocal(owner)
  if (local) {
    local.prefs = next(local)
    writeLocal(owner, local)
    listeners.forEach((l) => l(local))
  }
  const { rec } = await change((r) => {
    r.prefs = next(r)
  })
  return rec
}

/** Forgets every study day and badge, here and in the account (other devices drop theirs at
 * their next sync); the settings stay. */
export async function clearStudy(now = new Date()): Promise<StudyRecord> {
  const { rec } = await change((r) => {
    r.days = {}
    r.badges = {}
    r.cleared = dayKey(now)
  })
  return rec
}
