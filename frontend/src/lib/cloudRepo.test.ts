// SPDX-License-Identifier: GPL-3.0-or-later
import { beforeEach, describe, expect, it } from 'vitest'
import type { SupabaseClient } from '@supabase/supabase-js'
import fixture from '../fixtures/bishop-vs-pawns.lesson.json'
import type { Lesson } from '../types/lesson'
import type { Book } from './books'
import { cloudRepo, friendlyError } from './cloudRepo'

type Row = Record<string, unknown>
const KEYS: Record<string, string[]> = {
  lessons: ['user_id', 'id'],
  groups: ['user_id', 'id'],
  books: ['user_id', 'id'],
  user_settings: ['user_id', 'key'],
}

/** Enough of supabase-js over in-memory tables, with the database's own rules: each user
 * sees only their rows (RLS) and deleting a group clears its lessons' group_id. */
function fakeSupabase(me: string) {
  const tables: Record<string, Row[]> = { lessons: [], groups: [], books: [], user_settings: [] }
  const files = new Map<string, Blob>()
  const uploaded = new Map<string, string>()
  let clock = 0
  const calls: { table: string; op: string; rows?: Row[] }[] = []

  function query(table: string) {
    const filters: [string, unknown][] = []
    let op: 'select' | 'upsert' | 'update' | 'delete' = 'select'
    let payload: Row[] = []
    let patch: Row = {}
    let order: { col: string; asc: boolean } | null = null
    let range: [number, number] | null = null
    let single = false
    let among: [string, unknown[]] | null = null
    const mine = (r: Row) =>
      r.user_id === me &&
      filters.every(([k, v]) => r[k] === v) &&
      (!among || among[1].includes(r[among[0]]))
    const run = () => {
      const t = tables[table]
      calls.push({ table, op, rows: payload })
      if (op === 'upsert') {
        for (const row of payload) {
          if (row.user_id !== me) return { data: null, error: { message: 'RLS', code: '42501' } }
          if (table === 'lessons' && row.group_id) {
            const g = tables.groups.find((x) => x.user_id === me && x.id === row.group_id)
            if (!g) return { data: null, error: { message: 'fk', code: '23503' } }
          }
          const i = t.findIndex((r) => KEYS[table].every((k) => r[k] === row[k]))
          if (i >= 0) t[i] = { ...t[i], ...row }
          else t.push({ ...row })
        }
        return { data: null, error: null }
      }
      if (op === 'update') {
        t.filter(mine).forEach((r) => Object.assign(r, patch))
        return { data: null, error: null }
      }
      if (op === 'delete') {
        const gone = t.filter(mine)
        tables[table] = t.filter((r) => !gone.includes(r))
        if (table === 'groups') {
          for (const l of tables.lessons) {
            if (gone.some((g) => g.id === l.group_id && g.user_id === l.user_id)) l.group_id = null
          }
        }
        return { data: null, error: null }
      }
      let rows = t.filter(mine)
      if (order) {
        const { col, asc } = order
        rows = [...rows].sort((a, b) => (String(a[col]) < String(b[col]) ? -1 : 1) * (asc ? 1 : -1))
      }
      if (range) rows = rows.slice(range[0], range[1] + 1)
      return { data: single ? (rows[0] ?? null) : rows, error: null }
    }
    const q = {
      select: () => q,
      eq: (k: string, v: unknown) => (filters.push([k, v]), q),
      in: (k: string, v: unknown[]) => ((among = [k, v]), q),
      order: (col: string, o?: { ascending: boolean }) => {
        order ??= { col, asc: o?.ascending ?? true }
        return q
      },
      range: (a: number, b: number) => ((range = [a, b]), q),
      limit: (n: number) => ((range = [0, n - 1]), q),
      maybeSingle: () => ((single = true), q),
      upsert: (r: Row | Row[]) => ((op = 'upsert'), (payload = Array.isArray(r) ? r : [r]), q),
      update: (p: Row) => ((op = 'update'), (patch = p), q),
      delete: () => ((op = 'delete'), q),
      then: (ok: (v: unknown) => unknown) => Promise.resolve(run()).then(ok),
    }
    return q
  }

  const storage = {
    from: () => ({
      upload: async (path: string, blob: Blob) => {
        if (!path.startsWith(`${me}/`)) return { data: null, error: { message: 'RLS' } }
        // The bucket's policy: at most 10 PDFs, counting the new one.
        if (!files.has(path) && files.size >= 10)
          return { data: null, error: { message: 'new row violates row-level security policy' } }
        files.set(path, blob)
        uploaded.set(path, new Date(Date.UTC(2026, 0, 1, 0, 0, clock++)).toISOString())
        return { data: { path }, error: null }
      },
      download: async (path: string) =>
        files.has(path)
          ? { data: files.get(path)!, error: null }
          : { data: null, error: { message: 'not found' } },
      list: async (folder: string) => ({
        data: [...files.keys()]
          .filter((p) => p.startsWith(`${folder}/`))
          .sort()
          .map((p) => ({ name: p.slice(folder.length + 1), updated_at: uploaded.get(p) })),
        error: null,
      }),
      remove: async (paths: string[]) => {
        paths.forEach((p) => files.delete(p))
        return { data: [], error: null }
      },
    }),
  }
  const sb = { from: query, storage } as unknown as SupabaseClient
  return { sb, tables, files, calls }
}

const lesson = (id: string, createdAt: string, groupId: string | null = null): Lesson => ({
  ...(fixture as Lesson),
  id,
  createdAt,
  groupId,
})

const book = {
  id: 'b1',
  fingerprint: 'fp',
  title: 'Manual',
  pageCount: 3,
  groupId: '',
  createdAt: '2026-01-01',
  lastPage: 1,
  fileSize: 4,
  keepFile: false,
  pages: {},
  edits: {},
  drawn: {},
  lessons: {},
} satisfies Book

describe('cloud library', () => {
  let fake: ReturnType<typeof fakeSupabase>
  let repo: ReturnType<typeof cloudRepo>
  beforeEach(() => {
    fake = fakeSupabase('user-1')
    repo = cloudRepo(fake.sb, 'user-1')
  })

  it('writes every row with the signed-in user id', async () => {
    await repo.putGroups([{ id: 'g1', name: 'Endgames', order: 0, createdAt: '2026-01-01' }])
    await repo.putLesson(lesson('a', '2026-01-01T00:00:00Z', 'g1'))
    await repo.putSettings([{ key: 'resume:last', value: 'a' }])
    for (const c of fake.calls.filter((c) => c.op === 'upsert')) {
      expect(c.rows!.every((r) => r.user_id === 'user-1')).toBe(true)
    }
  })

  it('lists lessons newest first; the row decides title and group', async () => {
    await repo.putGroups([{ id: 'g1', name: 'Endgames', order: 0, createdAt: '2026-01-01' }])
    await repo.putLesson(lesson('a', '2026-01-01T00:00:00Z', 'g1'))
    await repo.putLesson(lesson('b', '2026-02-01T00:00:00Z'))
    expect((await repo.listLessons()).map((l) => l.id)).toEqual(['b', 'a'])
    await repo.changeLesson('a', (l) => {
      l.title = 'Renamed'
    })
    expect((await repo.getLesson('a'))?.title).toBe('Renamed')
    await repo.deleteGroup('g1')
    expect((await repo.getLesson('a'))?.groupId).toBeNull()
  })

  it('keeps a lesson whose group is gone, ungrouped', async () => {
    await repo.putLesson(lesson('a', '2026-01-01T00:00:00Z', 'missing'))
    expect((await repo.getLesson('a'))?.groupId).toBeNull()
    await repo.putLessons([lesson('b', '2026-01-01T00:00:00Z', 'missing')])
    expect((await repo.getLesson('b'))?.groupId).toBeNull()
  })

  it('does not see another user’s rows', async () => {
    await repo.putLesson(lesson('a', '2026-01-01T00:00:00Z'))
    const other = cloudRepo(fake.sb, 'user-2')
    // The fake client answers as user-1 (its session), like RLS would for user-2's own client.
    await expect(other.putLesson(lesson('x', '2026-01-01T00:00:00Z'))).rejects.toThrow('RLS')
  })

  it('keeps a book’s PDF in the user’s own folder and drops it with the book', async () => {
    await repo.putBook(book)
    expect((await repo.bookByFingerprint('fp'))?.id).toBe('b1')
    await repo.setBookFile('b1', new Blob(['%PDF'], { type: 'application/pdf' }))
    expect([...fake.files.keys()]).toEqual(['user-1/b1.pdf'])
    expect((await repo.getBook('b1'))?.keepFile).toBe(true)
    expect(await repo.getBookFile('b1')).toBeDefined()
    await repo.changeBook('b1', (b) => {
      b.lastPage = 3
    })
    expect((await repo.getBook('b1'))?.lastPage).toBe(3)
    expect((await repo.getBook('b1'))?.keepFile).toBe(true)
    await repo.deleteBook('b1')
    expect(fake.files.size).toBe(0)
    expect(await repo.getBook('b1')).toBeUndefined()
  })

  it('keeps every change to a book when several are saved at once', async () => {
    await repo.putBook(book)
    // The reader starts a lesson while pages are being looked at.
    await Promise.all([
      repo.changeBook('b1', (b) => {
        b.pages[1] = { regions: [], lead: null }
      }),
      repo.changeBook('b1', (b) => {
        b.starts = { 1: [{ id: 's1', x: 0.2, y: 0.3 }] }
      }),
      repo.changeBook('b1', (b) => {
        b.pages[2] = { regions: [], lead: null }
      }),
    ])
    const saved = (await repo.getBook('b1'))!
    expect(Object.keys(saved.pages)).toEqual(['1', '2'])
    expect(saved.starts?.[1]).toHaveLength(1)
  })

  it('saves the latest 10 PDFs, and keeps every book', async () => {
    const pdf = new Blob(['%PDF'], { type: 'application/pdf' })
    const names = () => [...fake.files.keys()].map((p) => p.replace('user-1/', '')).sort()
    const add = async (id: string) => {
      await repo.putBook({ ...book, id, fingerprint: id })
      await repo.setBookFile(id, pdf)
    }
    // Ids that sort against the upload order, one with a character the file name escapes.
    const ids = ['z y', ...'xwvutsrqp']
    for (const id of ids) await add(id)
    expect(fake.files.size).toBe(10)

    // Uploading a saved book again deletes nothing, and makes it the newest.
    await repo.setBookFile('z y', pdf)
    expect(fake.files.size).toBe(10)

    await add('a')
    expect(names()).toHaveLength(10)
    expect(names()).not.toContain('x.pdf')
    expect(names()).toContain('z%20y.pdf')
    expect((await repo.getBook('x'))?.keepFile).toBe(false)
    expect((await repo.getBook('z y'))?.keepFile).toBe(true)
    expect(await repo.listBooks()).toHaveLength(11)

    // Choosing the older book's PDF again saves it again; the next oldest makes room.
    await repo.setBookFile('x', pdf)
    expect((await repo.getBook('x'))?.keepFile).toBe(true)
    expect((await repo.getBook('w'))?.keepFile).toBe(false)
    expect(names()).toHaveLength(10)
  })

  it('refuses PDFs over the bucket limit before uploading', async () => {
    const big = { size: 51 * 1024 * 1024, type: 'application/pdf' } as Blob
    await expect(repo.setBookFile('b1', big)).rejects.toThrow('50 MB')
    expect(fake.files.size).toBe(0)
  })

  it('pages through more than a thousand lessons', async () => {
    const many = Array.from({ length: 1205 }, (_, i) =>
      lesson(
        `l${String(i).padStart(4, '0')}`,
        `2026-01-01T00:00:${String(i % 60).padStart(2, '0')}Z`,
      ),
    )
    await repo.putLessons(many)
    expect(await repo.listLessons()).toHaveLength(1205)
  })
})

describe('friendlyError', () => {
  it('explains the database quotas', () => {
    expect(friendlyError('QUOTA_EXCEEDED: your library is full (5000 of 5000 lessons).')).toBe(
      'Your library is full (5000 of 5000 lessons). Delete some lessons or books to make room.',
    )
    expect(friendlyError('duplicate key')).toBe('duplicate key')
  })
  it('explains paid access', () => {
    expect(friendlyError('NO_ACCESS: your free week or subscription has ended.')).toMatch(
      /^Your free week or subscription has ended/,
    )
    expect(friendlyError('SUBSCRIPTION_ACTIVE: cancel your subscription first.')).toMatch(
      /^Cancel your subscription/,
    )
    expect(friendlyError('FREE_LESSONS_USED: you have used your 3 free lessons.')).toBe(
      'You’ve made your 3 free lessons. Start your free week to make more.',
    )
  })
})
