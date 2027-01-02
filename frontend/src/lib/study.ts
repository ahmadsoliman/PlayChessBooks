// SPDX-License-Identifier: GPL-3.0-or-later
// The study record behind the streak, the daily goal and the badges. Days are the reader's own
// calendar days, in the time zone of the device they study on. One account setting (`study`)
// holds it, so it follows the reader to every device; a copy in this browser keeps it working
// offline and is merged back when the account can be reached. Without an account the record
// stays in this browser only, and moves into the account at the first sign-in.
//
// An account setting holds at most 16 KB (supabase/migrations, user_settings_value_size), so the
// record stays small: lessons are kept as short keys, and days older than KEEP_DAYS (or more,
// if the record is still too big) are folded into `past`: totals, and the dates as runs of days
// in a row. Streaks, badges and the goal read the same from that.
import { getAuth } from './auth'
import { repo } from './repo'

export interface StudyDay {
  /** Lessons played to the end that day, each once, as short keys (lessonKey). */
  lessons: string[]
  /** Guess the move: moves found on the first try (a lesson counts once a day). */
  found: number
  /** Rounds of Retry mistakes played through. */
  retries: number
  /** Puzzles solved (each PUZZLES_A_LESSON of them count as one lesson). */
  puzzles?: number
}

/** Solved puzzles that count as one lesson toward the daily goal and the streak. */
export const PUZZLES_A_LESSON = 5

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
  /** Days folded in, up to and including `until`. */
  past?: StudyPast
}

export interface StudyPast {
  until: string
  /** Runs of studied days, [first, last], oldest first. */
  runs: [string, string][]
  /** Different lessons among the folded days (a lesson played again after folding counts
   * again). */
  lessons: number
  found: number
  retries: number
}

export const GOALS = [1, 2, 3, 5] as const
export const DEFAULT_GOAL = 1
const KEY = 'study'
/** A day keeps this many lesson ids at most; more add nothing to a goal or a badge. */
const MAX_DAY_LESSONS = 20
/** Days kept whole; older ones are folded into `past`. */
export const KEEP_DAYS = 120
/** Days always kept whole, whatever the size: the week and today's goal read them. */
const MIN_KEEP_DAYS = 8
/** The record's JSON stays under this, well within the 16 KB a setting may hold. */
export const MAX_RECORD_CHARS = 12000

/** A short key for a lesson id (8 letters and digits), so a day's lessons take little room. */
export function lessonKey(id: string): string {
  let a = 0x811c9dc5
  let b = 0x01000193
  for (let i = 0; i < id.length; i++) {
    const c = id.charCodeAt(i)
    a = Math.imul(a ^ c, 0x01000193)
    b = Math.imul(b ^ c, 0x5bd1e995) ^ (b >>> 13)
  }
  const part = (n: number) => (n >>> 0).toString(36).padStart(7, '0').slice(-4)
  return part(a) + part(b)
}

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

/** Whether `key` was a day of study, kept whole or folded into `past`. */
function studiedOn(rec: StudyRecord, key: string): boolean {
  if (studied(rec.days[key])) return true
  return !!rec.past?.runs.some(([a, b]) => a <= key && key <= b)
}

/** Every studied date, kept and folded. */
function studiedDates(rec: StudyRecord): Set<string> {
  const out = new Set(Object.keys(rec.days).filter((k) => studied(rec.days[k])))
  for (const [a, b] of rec.past?.runs ?? []) for (let d = a; d <= b; d = addDays(d, -1)) out.add(d)
  return out
}

export interface Streak {
  /** Days in a row up to today, or up to yesterday while today has nothing yet. */
  current: number
  best: number
  today: boolean
}

export function streakOf(rec: StudyRecord, today = dayKey()): Streak {
  const dates = studiedDates(rec)
  const has = (k: string) => dates.has(k)
  const isToday = has(today)
  let current = 0
  for (let k = isToday ? today : addDays(today, 1); has(k); k = addDays(k, 1)) current++
  // The longest run anywhere in the record.
  let best = 0
  for (const k of dates) {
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
    return { key, studied: studiedOn(rec, key) }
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
  const p = rec.past
  return {
    lessons: ids.size + (p?.lessons ?? 0),
    found: found + (p?.found ?? 0),
    retries: retries + (p?.retries ?? 0),
  }
}

/** Whether this lesson is in today's study (for the end card). */
export const studiedToday = (rec: StudyRecord, lessonId: string, today = dayKey()) =>
  !!rec.days[today]?.lessons.includes(lessonKey(lessonId))

// ---- Folding old days ----

/** The runs with `dates` added, joined where they touch, oldest first. */
const addRuns = (runs: [string, string][], dates: string[]) =>
  mergeRuns([...runs, ...dates.map((d): [string, string] => [d, d])])

/** Folds the days up to and including `until` into `past`. */
function foldUntil(rec: StudyRecord, until: string) {
  const old = Object.keys(rec.days).filter((k) => k <= until)
  if (!old.length) return
  const studiedOld = old.filter((k) => studied(rec.days[k]))
  const kept = new Set(
    Object.entries(rec.days)
      .filter(([k]) => k > until)
      .flatMap(([, d]) => d.lessons),
  )
  const ids = new Set<string>()
  const p: StudyPast = rec.past
    ? { ...rec.past, runs: [...rec.past.runs] }
    : { until, runs: [], lessons: 0, found: 0, retries: 0 }
  for (const k of old) {
    const d = rec.days[k]
    d.lessons.forEach((id) => !kept.has(id) && ids.add(id))
    p.found += d.found
    p.retries += d.retries
    delete rec.days[k]
  }
  p.lessons += ids.size
  p.runs = addRuns(p.runs, studiedOld)
  if (until > p.until) p.until = until
  rec.past = p
}

/** Keeps the record small: days older than KEEP_DAYS are folded, then more of the oldest
 * while it is still too big (never the last MIN_KEEP_DAYS). */
export function trimRecord(rec: StudyRecord, today = dayKey()): StudyRecord {
  foldUntil(rec, addDays(today, KEEP_DAYS))
  const keys = Object.keys(rec.days).sort()
  const floor = addDays(today, MIN_KEEP_DAYS - 1)
  while (JSON.stringify(rec).length > MAX_RECORD_CHARS && keys.length && keys[0] < floor)
    foldUntil(rec, keys.shift()!)
  return rec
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
    ...(Number.isFinite(d.puzzles) ? { puzzles: Math.max(0, Number(d.puzzles)) } : {}),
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
  if (typeof r.cleared === 'string' && isDay(r.cleared)) out.cleared = r.cleared
  const past = cleanPast(r.past)
  if (past) out.past = past
  return out
}

const isDay = (v: unknown): v is string => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v)
const count = (v: unknown) => (Number.isFinite(v) ? Math.max(0, Math.floor(Number(v))) : 0)

function cleanPast(v: unknown): StudyPast | null {
  if (!v || typeof v !== 'object') return null
  const p = v as Partial<StudyPast>
  if (!isDay(p.until)) return null
  const runs = (Array.isArray(p.runs) ? p.runs : []).filter(
    (r): r is [string, string] =>
      Array.isArray(r) && isDay(r[0]) && isDay(r[1]) && r[0] <= r[1] && r[1] <= p.until!,
  )
  return {
    until: p.until,
    runs: mergeRuns(runs),
    lessons: count(p.lessons),
    found: count(p.found),
    retries: count(p.retries),
  }
}

/** Runs sorted and joined where they overlap or touch. */
function mergeRuns(runs: [string, string][]): [string, string][] {
  const out: [string, string][] = []
  for (const [a, b] of [...runs].sort((x, y) => (x[0] < y[0] ? -1 : 1))) {
    const last = out[out.length - 1]
    if (last && addDays(last[1], -1) >= a) {
      if (b > last[1]) last[1] = b
    } else out.push([a, b])
  }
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
    past: undefined,
  }
}

/** Both copies in one: every day and badge of either. A day's counts take the larger, since
 * both copies may hold the same lessons; the newer settings win. */
export function mergeRecords(first: StudyRecord, second: StudyRecord): StudyRecord {
  const cleared = [first.cleared, second.cleared].filter(Boolean).sort().pop()
  const a = afterClear(first, cleared)
  const b = afterClear(second, cleared)
  const out: StudyRecord = { ...emptyRecord(), ...(cleared ? { cleared } : {}) }
  // The folded days of the copy that folded more; its days are in there, so neither copy's
  // days up to that date come in again.
  const until = [a.past?.until, b.past?.until].filter(Boolean).sort().pop()
  const top = [a.past, b.past].filter((p): p is StudyPast => !!p && p.until === until)
  if (top.length)
    out.past = {
      until: until!,
      runs: mergeRuns(top.flatMap((p) => p.runs)),
      lessons: Math.max(...top.map((p) => p.lessons)),
      found: Math.max(...top.map((p) => p.found)),
      retries: Math.max(...top.map((p) => p.retries)),
    }
  for (const k of new Set([...Object.keys(a.days), ...Object.keys(b.days)])) {
    if (until && k <= until) continue
    const x = a.days[k]
    const y = b.days[k]
    out.days[k] =
      x && y
        ? {
            lessons: [...new Set([...x.lessons, ...y.lessons])].slice(0, MAX_DAY_LESSONS),
            found: Math.max(x.found, y.found),
            retries: Math.max(x.retries, y.retries),
            ...(x.puzzles || y.puzzles
              ? { puzzles: Math.max(x.puzzles ?? 0, y.puzzles ?? 0) }
              : {}),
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
  const rec = trimRecord(cloud ? mergeRecords(local, cloud) : local)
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
    trimRecord(rec)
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
    const lesson = lessonKey(end.lessonId)
    const first = !day.lessons.includes(lesson)
    if (first && day.lessons.length < MAX_DAY_LESSONS) day.lessons.push(lesson)
    const s = end.score
    if (first && s) day.found += s.found
    const given = [...(end.given ?? [])]
    if (s && s.asked >= 5 && s.found === s.asked) given.push('sharp-eye')
    return award(rec, key, given)
  })
  return result
}

/** A puzzle was solved: on the first try it is a move found too. Each PUZZLES_A_LESSON of the
 * day's puzzles count as a lesson. Returns the badges it earned now. */
export async function recordPuzzle(firstTry: boolean, now = new Date()): Promise<string[]> {
  const key = dayKey(now)
  const { result } = await change((rec) => {
    const day = today(rec, key)
    day.puzzles = (day.puzzles ?? 0) + 1
    if (firstTry) day.found++
    if (day.puzzles % PUZZLES_A_LESSON === 0 && day.lessons.length < MAX_DAY_LESSONS)
      day.lessons.push(lessonKey(`puzzles-${key}-${day.puzzles}`))
    return award(rec, key)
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
    delete r.past
    r.cleared = dayKey(now)
  })
  return rec
}
