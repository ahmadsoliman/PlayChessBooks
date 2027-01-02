// SPDX-License-Identifier: GPL-3.0-or-later
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { repo } from './repo'

// Signed in as "u1" unless a test signs out; the account's setting lives in the browser
// database of the unit tests (src/test-setup.ts).
const auth = vi.hoisted(() => ({ signedIn: true }))
vi.mock('./auth', () => ({
  getAuth: () =>
    auth.signedIn
      ? { status: 'signedIn', account: { id: 'u1', email: null, name: null, providers: [] } }
      : { status: 'signedOut' },
}))

import {
  addDays,
  clearStudy,
  cleanRecord,
  dayKey,
  dropLocalStudy,
  emptyRecord,
  KEEP_DAYS,
  lastDays,
  lessonKey,
  MAX_RECORD_CHARS,
  lessonsOn,
  loadStudy,
  mergeRecords,
  recordLessonEnd,
  recordPuzzle,
  recordRetryDone,
  setStudyPrefs,
  streakOf,
  totalsOf,
  trimRecord,
  type StudyRecord,
} from './study'

// Today is Thursday, Dec 31, 2026 for every test here, so old days fold the same way always.
beforeAll(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date(2026, 11, 31, 12))
})
afterAll(() => vi.useRealTimers())

const at = (key: string, hour = 10) => {
  const [y, m, d] = key.split('-').map(Number)
  return new Date(y, m - 1, d, hour)
}

/** A record with a lesson on each of these days. */
const withDays = (...keys: string[]): StudyRecord => ({
  ...emptyRecord(),
  days: Object.fromEntries(keys.map((k) => [k, { lessons: [`l-${k}`], found: 0, retries: 0 }])),
})

beforeEach(async () => {
  auth.signedIn = true
  localStorage.clear()
  await repo().deleteSetting('study')
})

describe('days', () => {
  it('uses the local calendar date', () => {
    expect(dayKey(new Date(2026, 0, 5, 23, 59))).toBe('2026-01-05')
    expect(dayKey(new Date(2026, 0, 6, 0, 1))).toBe('2026-01-06')
  })

  it('steps across months and years', () => {
    expect(addDays('2026-01-01', 1)).toBe('2025-12-31')
    expect(addDays('2024-03-01', 1)).toBe('2024-02-29')
    expect(addDays('2026-12-31', -1)).toBe('2027-01-01')
  })
})

describe('streak', () => {
  it('counts days in a row up to today', () => {
    const s = streakOf(withDays('2026-12-29', '2026-12-30', '2026-12-31'), '2026-12-31')
    expect(s).toEqual({ current: 3, best: 3, today: true })
  })

  it('keeps yesterday’s streak while today has nothing yet', () => {
    const s = streakOf(withDays('2026-12-29', '2026-12-30'), '2026-12-31')
    expect(s).toEqual({ current: 2, best: 2, today: false })
  })

  it('ends after a day without study, and remembers the best run', () => {
    const rec = withDays('2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04', '2026-12-29')
    expect(streakOf(rec, '2026-12-31')).toEqual({ current: 0, best: 4, today: false })
    expect(streakOf(rec, '2026-12-29')).toMatchObject({ current: 1, best: 4 })
  })

  it('counts a day with only a round of Retry mistakes', () => {
    const rec = emptyRecord()
    rec.days['2026-12-31'] = { lessons: [], found: 0, retries: 1 }
    expect(streakOf(rec, '2026-12-31').current).toBe(1)
  })

  it('shows the last seven days, today last', () => {
    const days = lastDays(withDays('2026-12-31', '2026-12-25'), 7, '2026-12-31')
    expect(days.map((d) => d.key)).toEqual([
      '2026-12-25',
      '2026-12-26',
      '2026-12-27',
      '2026-12-28',
      '2026-12-29',
      '2026-12-30',
      '2026-12-31',
    ])
    expect(days.map((d) => d.studied)).toEqual([true, false, false, false, false, false, true])
  })
})

describe('recording study', () => {
  it('counts each lesson once a day, with its first-try moves once', async () => {
    const now = at('2026-12-31')
    expect(await recordLessonEnd({ lessonId: 'a', score: { found: 4, asked: 6 } }, now)).toEqual([
      'first-lesson',
    ])
    await recordLessonEnd({ lessonId: 'a', score: { found: 6, asked: 6 } }, now)
    await recordLessonEnd({ lessonId: 'b' }, now)
    const rec = await loadStudy()
    expect(lessonsOn(rec, '2026-12-31')).toBe(2)
    expect(totalsOf(rec)).toEqual({ lessons: 2, found: 4, retries: 0 })
  })

  it('counts puzzles: a first try as a move found, and five of them as a lesson', async () => {
    const now = at('2026-12-31')
    for (let i = 0; i < 4; i++) await recordPuzzle(i % 2 === 0, now)
    expect(lessonsOn(await loadStudy(), '2026-12-31')).toBe(0)
    await recordPuzzle(false, now)
    const rec = await loadStudy()
    expect(lessonsOn(rec, '2026-12-31')).toBe(1)
    expect(totalsOf(rec)).toMatchObject({ lessons: 1, found: 2 })
  })

  it('gives Sharp eye for every move found in a lesson that asks five or more', async () => {
    const now = at('2026-12-31')
    expect(await recordLessonEnd({ lessonId: 'a', score: { found: 4, asked: 4 } }, now)).toEqual([
      'first-lesson',
    ])
    expect(await recordLessonEnd({ lessonId: 'b', score: { found: 5, asked: 5 } }, now)).toEqual([
      'sharp-eye',
    ])
  })

  it('gives the badges that finishing a chapter or a book brings, once', async () => {
    const now = at('2026-12-31')
    const ids = await recordLessonEnd({ lessonId: 'a', given: ['chapter', 'free-book'] }, now)
    expect(ids).toEqual(['first-lesson', 'chapter', 'free-book'])
    expect(await recordLessonEnd({ lessonId: 'b', given: ['chapter'] }, now)).toEqual([])
  })

  it('gives Second chance for a round of Retry mistakes, and streak badges', async () => {
    expect(await recordRetryDone(at('2026-12-29'))).toEqual(['second-chance'])
    await recordLessonEnd({ lessonId: 'a' }, at('2026-12-30'))
    expect(await recordLessonEnd({ lessonId: 'b' }, at('2026-12-31'))).toEqual(['streak-3'])
    expect((await loadStudy()).badges['streak-3']).toBe('2026-12-31')
  })

  it('keeps a new goal in this browser at once, before the account has it', async () => {
    await loadStudy()
    const saving = setStudyPrefs({ goal: 5 })
    expect(JSON.parse(localStorage.getItem('pcb-study:u1')!).prefs.goal).toBe(5)
    await saving
    expect(cleanRecord(await repo().getSetting('study')).prefs?.goal).toBe(5)
  })

  it('keeps the daily goal and hiding, newest choice first', async () => {
    let rec = await setStudyPrefs({ goal: 3 })
    expect(rec.prefs).toMatchObject({ goal: 3, hidden: false })
    rec = await setStudyPrefs({ hidden: true })
    expect(rec.prefs).toMatchObject({ goal: 3, hidden: true })
  })
})

describe('devices and the account', () => {
  it('saves to the account and to this browser', async () => {
    await recordLessonEnd({ lessonId: 'a' }, at('2026-12-31'))
    const cloud = cleanRecord(await repo().getSetting('study'))
    expect(cloud.days['2026-12-31'].lessons).toEqual([lessonKey('a')])
    expect(JSON.parse(localStorage.getItem('pcb-study:u1')!).days['2026-12-31'].lessons).toEqual([
      lessonKey('a'),
    ])
  })

  it('works offline and sends the days when the account can be reached again', async () => {
    const put = vi.spyOn(repo(), 'putSettings').mockRejectedValueOnce(new Error('offline'))
    const get = vi.spyOn(repo(), 'getSetting').mockRejectedValueOnce(new Error('offline'))
    await recordLessonEnd({ lessonId: 'offline' }, at('2026-12-31'))
    expect(await repo().getSetting('study')).toBeUndefined()
    put.mockRestore()
    get.mockRestore()
    await loadStudy()
    const cloud = cleanRecord(await repo().getSetting('study'))
    expect(cloud.days['2026-12-31'].lessons).toEqual([lessonKey('offline')])
  })

  it('merges what another device saved in the account', async () => {
    await recordLessonEnd({ lessonId: 'here' }, at('2026-12-30'))
    // Another device added a day.
    const cloud = cleanRecord(await repo().getSetting('study'))
    cloud.days['2026-12-31'] = { lessons: ['there'], found: 2, retries: 0 }
    await repo().putSettings([{ key: 'study', value: cloud }])
    const rec = await loadStudy()
    expect(Object.keys(rec.days).sort()).toEqual(['2026-12-30', '2026-12-31'])
  })

  it('keeps a guest record in this browser and moves it into the account at sign-in', async () => {
    auth.signedIn = false
    await recordLessonEnd({ lessonId: 'free-x/example-1' }, at('2026-12-31'))
    expect(await repo().getSetting('study')).toBeUndefined()
    expect(localStorage.getItem('pcb-study:guest')).not.toBeNull()
    auth.signedIn = true
    const rec = await loadStudy()
    expect(rec.days['2026-12-31'].lessons).toEqual([lessonKey('free-x/example-1')])
    expect(localStorage.getItem('pcb-study:guest')).toBeNull()
    expect(cleanRecord(await repo().getSetting('study')).badges['first-lesson']).toBe('2026-12-31')
  })

  it('drops this browser’s copy at sign-out', async () => {
    await recordLessonEnd({ lessonId: 'a' }, at('2026-12-31'))
    dropLocalStudy('u1')
    expect(localStorage.getItem('pcb-study:u1')).toBeNull()
  })

  it('clears days and badges, and another device’s older copy doesn’t bring them back', async () => {
    await recordLessonEnd({ lessonId: 'a' }, at('2026-12-30'))
    const old = await loadStudy()
    await setStudyPrefs({ goal: 2 })
    const cleared = await clearStudy(at('2026-12-31'))
    expect(cleared.days).toEqual({})
    expect(cleared.badges).toEqual({})
    expect(cleared.prefs?.goal).toBe(2)
    // A device that hasn't seen the clear, with a day after it too.
    const other = {
      ...old,
      days: { ...old.days, '2027-01-01': { lessons: ['b'], found: 0, retries: 0 } },
    }
    const merged = mergeRecords(cleared, other)
    expect(Object.keys(merged.days)).toEqual(['2027-01-01'])
    expect(merged.badges).toEqual({})
  })
})

describe('reading a stored record', () => {
  it('leaves out anything malformed', () => {
    const rec = cleanRecord({
      days: { 'not-a-day': { lessons: ['a'] }, '2026-12-31': { lessons: ['a', 3], found: 'x' } },
      badges: { 'first-lesson': '2026-12-31', invented: '2026-12-31' },
      prefs: { goal: 99, hidden: 'yes' },
    })
    expect(rec.days).toEqual({ '2026-12-31': { lessons: ['a'], found: 0, retries: 0 } })
    expect(rec.badges).toEqual({ 'first-lesson': '2026-12-31' })
    expect(rec.prefs).toMatchObject({ goal: 1, hidden: true })
    expect(cleanRecord(null)).toEqual(emptyRecord())
  })

  it('merges two copies: every day, the larger counts, the earliest badge date', () => {
    const a: StudyRecord = {
      ...emptyRecord(),
      days: { '2026-12-31': { lessons: ['x'], found: 3, retries: 1 } },
      badges: { 'first-lesson': '2026-12-31' },
      prefs: { goal: 2, hidden: false, at: '2026-12-31T10:00:00Z' },
    }
    const b: StudyRecord = {
      ...emptyRecord(),
      days: {
        '2026-12-31': { lessons: ['x', 'y'], found: 1, retries: 0 },
        '2026-12-30': { lessons: ['z'], found: 0, retries: 0 },
      },
      badges: { 'first-lesson': '2026-12-30' },
      prefs: { goal: 5, hidden: true, at: '2026-12-31T11:00:00Z' },
    }
    const m = mergeRecords(a, b)
    expect(m.days['2026-12-31']).toEqual({ lessons: ['x', 'y'], found: 3, retries: 1 })
    expect(m.days['2026-12-30'].lessons).toEqual(['z'])
    expect(m.badges['first-lesson']).toBe('2026-12-30')
    expect(m.prefs).toMatchObject({ goal: 5, hidden: true })
  })
})

describe('keeping the record small', () => {
  it('gives each lesson a short key of its own', () => {
    const ids = Array.from({ length: 2000 }, (_, i) => `free-chess-fundamentals/example-${i}`)
    const keys = ids.map(lessonKey)
    expect(new Set(keys).size).toBe(ids.length)
    expect(keys.every((k) => /^[0-9a-z]{8}$/.test(k))).toBe(true)
    expect(lessonKey('a6f1c2e0-0000-4000-8000-000000000001')).toBe(
      lessonKey('a6f1c2e0-0000-4000-8000-000000000001'),
    )
  })

  it('folds old days into totals and runs, and reads the same', () => {
    const today = '2026-12-31'
    const rec = emptyRecord()
    // 10 days in a row long ago, then a gap, then the last 3 days.
    for (let n = 200; n > 190; n--)
      rec.days[addDays(today, n)] = { lessons: [`old-${n % 4}`], found: 2, retries: 1 }
    for (let n = 2; n >= 0; n--)
      rec.days[addDays(today, n)] = { lessons: ['old-0', `new-${n}`], found: 1, retries: 0 }
    const before = { streak: streakOf(rec, today), totals: totalsOf(rec) }
    trimRecord(rec, today)
    expect(Object.keys(rec.days).sort()).toEqual([addDays(today, 2), addDays(today, 1), today])
    expect(rec.past).toEqual({
      until: addDays(today, KEEP_DAYS),
      runs: [[addDays(today, 200), addDays(today, 191)]],
      // old-1, old-2 and old-3; old-0 is played again in the days kept.
      lessons: 3,
      found: 20,
      retries: 10,
    })
    expect(streakOf(rec, today)).toEqual(before.streak)
    expect(streakOf(rec, today).best).toBe(10)
    expect(totalsOf(rec)).toEqual(before.totals)
  })

  it('stays under the limit through years of study, with today and the week whole', () => {
    let rec = emptyRecord()
    const today = '2026-12-31'
    for (let n = 3 * 365; n >= 0; n--) {
      const key = addDays(today, n)
      rec.days[key] = {
        lessons: Array.from({ length: 20 }, (_, i) => lessonKey(`${key}-${i}`)),
        found: 30,
        retries: 2,
      }
      if (n % 30 === 0) rec = trimRecord(rec, key)
    }
    trimRecord(rec, today)
    expect(JSON.stringify(rec).length).toBeLessThanOrEqual(MAX_RECORD_CHARS)
    expect(Object.keys(rec.days).length).toBeGreaterThanOrEqual(8)
    expect(lessonsOn(rec, today)).toBe(20)
    expect(streakOf(rec, today).current).toBe(3 * 365 + 1)
    expect(totalsOf(rec).found).toBe(30 * (3 * 365 + 1))
  })

  it('merges a copy that folded more with one that folded less', () => {
    const today = '2026-12-31'
    const full = withDays(addDays(today, 150), addDays(today, 149), addDays(today, 1))
    const folded = trimRecord(structuredClone(full), today)
    // Another device still holds the old days whole, and has studied today.
    const other = structuredClone(full)
    other.days[today] = { lessons: ['t'], found: 0, retries: 0 }
    const m = mergeRecords(folded, other)
    expect(m.past).toEqual(folded.past)
    expect(Object.keys(m.days).sort()).toEqual([addDays(today, 1), today])
    expect(totalsOf(m).lessons).toBe(4)
    expect(streakOf(m, today)).toMatchObject({ current: 2, best: 2 })
  })
})
