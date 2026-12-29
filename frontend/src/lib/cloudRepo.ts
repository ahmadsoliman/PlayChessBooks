// SPDX-License-Identifier: GPL-3.0-or-later
// The signed-in user's library in Supabase (supabase/migrations). Row Level Security lets a
// user read and write only rows with their own user_id; the user_id filters below are for the
// indexes, not safety. The PDFs they keep are in bookFiles.ts.
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Book } from './books'
import { bookFiles, TooManyFiles } from './bookFiles'
import { FREE_LESSONS, SAVED_PDFS } from './billing'
import type { Repo } from './repo'
import type { Group, Lesson } from '../types/lesson'

/** The most a kept PDF may weigh (the bucket's file_size_limit, and MAX_BYTES in api/). */
export const MAX_BOOK_FILE = 50 * 1024 * 1024
const PAGE = 1000 // PostgREST answers at most this many rows at once

interface LessonRow {
  id: string
  group_id: string | null
  title: string
  data: Lesson
}
interface GroupRow {
  id: string
  name: string
  sort_order: number
  created_at: string
}
interface BookRow {
  id: string
  group_id: string | null
  title: string
  has_file: boolean
  data: Book
}

const LESSON_COLS = 'id, group_id, title, data'
const BOOK_COLS = 'id, group_id, title, has_file, data'

/** The row's columns win over the copies inside `data` (a deleted group clears group_id). */
const toLesson = (r: LessonRow): Lesson => ({
  ...r.data,
  id: r.id,
  groupId: r.group_id,
  title: r.title,
})
const toGroup = (r: GroupRow): Group => ({
  id: r.id,
  name: r.name,
  order: r.sort_order,
  createdAt: r.created_at,
})
const toBook = (r: BookRow): Book => ({
  ...r.data,
  id: r.id,
  groupId: r.group_id ?? '',
  title: r.title,
  keepFile: r.has_file,
})

/** The database's per-account limits (supabase/migrations) in the app's words. */
export function friendlyError(message: string): string {
  const quota = message.match(/^QUOTA_EXCEEDED: (.*)$/)
  if (quota) {
    const why = quota[1].charAt(0).toUpperCase() + quota[1].slice(1)
    return `${why} Delete some lessons or books to make room.`
  }
  if (message.startsWith('FREE_LESSONS_USED:'))
    return `You’ve made your ${FREE_LESSONS} free lessons. Start your free week to make more.`
  if (message.startsWith('NO_ACCESS:'))
    return 'Your free week or subscription has ended, so nothing new can be saved. Start a subscription on the Account page to keep adding lessons.'
  if (message.startsWith('SUBSCRIPTION_ACTIVE:'))
    return 'Cancel your subscription on the Account page first, then delete the account.'
  return message
}

function check<T>(res: { data: T; error: { message: string; code?: string } | null }): T {
  if (res.error)
    throw Object.assign(new Error(friendlyError(res.error.message)), {
      code: res.error.code,
      // The plan is needed (lib/paywall.ts shows the offer).
      noAccess: /^(FREE_LESSONS_USED|NO_ACCESS):/.test(res.error.message),
    })
  return res.data
}

const FOREIGN_KEY = '23503'

export function cloudRepo(sb: SupabaseClient, userId: string): Repo {
  const lessonRow = (l: Lesson) => ({
    user_id: userId,
    id: l.id,
    group_id: l.groupId,
    title: l.title,
    created_at: l.createdAt,
    data: l,
  })
  const bookRow = (b: Book) => ({
    user_id: userId,
    id: b.id,
    fingerprint: b.fingerprint,
    group_id: b.groupId || null,
    title: b.title,
    has_file: b.keepFile,
    created_at: b.createdAt,
    data: b,
  })
  const files = bookFiles(sb, userId)

  /** Before a PDF is uploaded: delete the ones uploaded longest ago, so that with the new one
   * the account has at most SAVED_PDFS. Their books and lessons stay in the library, and
   * opening such a book on another device asks for its PDF again. */
  async function makeRoomFor(bookId: string) {
    const others = (await files.list())
      .filter((f) => f.bookId !== bookId)
      .sort((x, y) => x.uploadedAt.localeCompare(y.uploadedAt))
    const old = others.slice(0, Math.max(0, others.length - (SAVED_PDFS - 1))).map((f) => f.bookId)
    if (!old.length) return
    await files.remove(old)
    check(await sb.from('books').update({ has_file: false }).eq('user_id', userId).in('id', old))
  }

  async function all<T>(
    table: string,
    cols: string,
    order: string,
    ascending: boolean,
  ): Promise<T[]> {
    const out: T[] = []
    for (let from = 0; ; from += PAGE) {
      const rows = check(
        await sb
          .from(table)
          .select(cols)
          .eq('user_id', userId)
          .order(order, { ascending })
          .order('id')
          .range(from, from + PAGE - 1),
      ) as T[]
      out.push(...rows)
      if (rows.length < PAGE) return out
    }
  }

  async function groupIds(): Promise<Set<string>> {
    const rows = await all<{ id: string }>('groups', 'id', 'id', true)
    return new Set(rows.map((r) => r.id))
  }

  async function upsertLessons(lessons: Lesson[]) {
    for (let i = 0; i < lessons.length; i += 50) {
      check(await sb.from('lessons').upsert(lessons.slice(i, i + 50).map(lessonRow)))
    }
  }

  const getLesson = async (id: string) => {
    const row = check(
      await sb.from('lessons').select(LESSON_COLS).eq('user_id', userId).eq('id', id).maybeSingle(),
    ) as LessonRow | null
    return row ? toLesson(row) : undefined
  }

  const getBook = async (id: string) => {
    const row = check(
      await sb.from('books').select(BOOK_COLS).eq('user_id', userId).eq('id', id).maybeSingle(),
    ) as BookRow | null
    return row ? toBook(row) : undefined
  }

  const putBook = async (b: Book) => {
    check(await sb.from('books').upsert(bookRow(b)))
  }

  /** Changes to one book, one after the other: each reads the whole record and writes it back,
   * so two at once (a page's lessons and a border the reader moved) would undo one of them. */
  const changing = new Map<string, Promise<void>>()
  const inTurn = (id: string, change: () => Promise<void>) => {
    const mine = (changing.get(id) ?? Promise.resolve()).catch(() => {}).then(change)
    changing.set(id, mine)
    return mine.finally(() => {
      if (changing.get(id) === mine) changing.delete(id)
    })
  }

  return {
    kind: 'cloud',
    async putLesson(l) {
      try {
        await upsertLessons([l])
      } catch (e) {
        // Its group was deleted meanwhile (on another device): keep the lesson, ungrouped.
        if ((e as { code?: string }).code !== FOREIGN_KEY) throw e
        await upsertLessons([{ ...l, groupId: null }])
      }
    },
    async putLessons(lessons) {
      if (!lessons.length) return
      const known = await groupIds()
      await upsertLessons(
        lessons.map((l) => (l.groupId && !known.has(l.groupId) ? { ...l, groupId: null } : l)),
      )
    },
    getLesson,
    listLessons: async () =>
      (await all<LessonRow>('lessons', LESSON_COLS, 'created_at', false)).map(toLesson),
    async changeLesson(id, fn) {
      const l = await getLesson(id)
      if (!l) return
      fn(l)
      await this.putLesson(l)
    },
    async deleteLesson(id) {
      check(await sb.from('lessons').delete().eq('user_id', userId).eq('id', id))
    },

    listGroups: async () =>
      (await all<GroupRow>('groups', 'id, name, sort_order, created_at', 'sort_order', true)).map(
        toGroup,
      ),
    async putGroups(groups) {
      if (!groups.length) return
      const rows = groups.map((g) => ({
        user_id: userId,
        id: g.id,
        name: g.name,
        sort_order: g.order,
        created_at: g.createdAt,
      }))
      check(await sb.from('groups').upsert(rows))
    },
    async renameGroup(id, name) {
      check(await sb.from('groups').update({ name }).eq('user_id', userId).eq('id', id))
    },
    async deleteGroup(id) {
      // The foreign key sets the group's lessons' group_id to null.
      check(await sb.from('groups').delete().eq('user_id', userId).eq('id', id))
    },

    getBook,
    listBooks: async () => (await all<BookRow>('books', BOOK_COLS, 'created_at', true)).map(toBook),
    async bookByFingerprint(fp) {
      const rows = check(
        await sb
          .from('books')
          .select(BOOK_COLS)
          .eq('user_id', userId)
          .eq('fingerprint', fp)
          .order('created_at')
          .limit(1),
      ) as BookRow[]
      return rows[0] ? toBook(rows[0]) : undefined
    },
    putBook,
    changeBook: (id, fn) =>
      inTurn(id, async () => {
        const b = await getBook(id)
        if (!b) return
        fn(b)
        await putBook(b)
      }),
    async deleteBook(id) {
      const b = await getBook(id)
      if (b?.keepFile) await files.remove([id])
      check(await sb.from('books').delete().eq('user_id', userId).eq('id', id))
    },
    getBookFile: (id, onProgress) => files.get(id, onProgress),
    async setBookFile(id, file, onProgress) {
      if (file) {
        if (file.size > MAX_BOOK_FILE) {
          throw new Error('This PDF is larger than 50 MB, so it can’t be kept with the book.')
        }
        await makeRoomFor(id)
        const pdf =
          file.type === 'application/pdf' ? file : new Blob([file], { type: 'application/pdf' })
        await files.put(id, pdf, onProgress).catch((e: unknown) => {
          throw e instanceof TooManyFiles
            ? new Error(
                'The PDF could not be saved in your account. The book and its lessons are in your library.',
              )
            : e
        })
      } else {
        await files.remove([id])
      }
      check(
        await sb
          .from('books')
          .update({ has_file: Boolean(file) })
          .eq('user_id', userId)
          .eq('id', id),
      )
    },

    async getSetting<T>(key: string) {
      const row = check(
        await sb
          .from('user_settings')
          .select('value')
          .eq('user_id', userId)
          .eq('key', key)
          .maybeSingle(),
      ) as { value: T } | null
      return row?.value ?? undefined
    },
    async putSettings(entries) {
      if (!entries.length) return
      const rows = entries.map((e) => ({ user_id: userId, key: e.key, value: e.value }))
      check(await sb.from('user_settings').upsert(rows))
    },
    async deleteSetting(key) {
      check(await sb.from('user_settings').delete().eq('user_id', userId).eq('key', key))
    },
  }
}
