// SPDX-License-Identifier: GPL-3.0-or-later
import 'fake-indexeddb/auto'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import fixture from '../fixtures/bishop-vs-pawns.lesson.json'
import type { Lesson } from '../types/lesson'
import { LibraryDb } from './db'
import { dexieRepo } from './localRepo'
import { isNetworkError, OFFLINE_WRITE, offlineRepo } from './offlineRepo'
import type { Repo } from './repo'

const lesson = (id: string): Lesson => ({ ...(fixture as Lesson), id, groupId: null })

/** A stand-in for the cloud library that can lose its network. */
function flakyCloud(): { repo: Repo; down: (yes: boolean) => void } {
  const db = new LibraryDb(`cloud-${Math.random()}`)
  const inner = dexieRepo(() => db)
  let isDown = false
  const repo = new Proxy(inner, {
    get(target, prop) {
      const v = target[prop as keyof Repo]
      if (typeof v !== 'function') return v
      return (...args: unknown[]) =>
        isDown
          ? Promise.reject(new TypeError('Failed to fetch'))
          : (v as (...a: unknown[]) => unknown).apply(target, args)
    },
  })
  return { repo, down: (yes) => (isDown = yes) }
}

let cloud: ReturnType<typeof flakyCloud>
let cache: Repo
let repo: Repo

beforeEach(() => {
  cloud = flakyCloud()
  const db = new LibraryDb(`cache-${Math.random()}`)
  cache = dexieRepo(() => db)
  repo = offlineRepo(cloud.repo, cache)
})
afterEach(() => vi.unstubAllGlobals())

describe('offlineRepo', () => {
  it('reads from the cloud and answers from the copy when the network is down', async () => {
    await repo.putLesson(lesson('a'))
    await repo.putLesson(lesson('b'))
    expect((await repo.listLessons()).map((l) => l.id).sort()).toEqual(['a', 'b'])
    await new Promise((r) => setTimeout(r, 10)) // the copy is kept in the background
    cloud.down(true)
    expect((await repo.listLessons()).map((l) => l.id).sort()).toEqual(['a', 'b'])
    expect((await repo.getLesson('a'))?.id).toBe('a')
  })

  it('drops lessons from the copy that were deleted elsewhere', async () => {
    await repo.putLesson(lesson('a'))
    await repo.putLesson(lesson('b'))
    await cloud.repo.deleteLesson('b') // on another device
    await repo.listLessons()
    await new Promise((r) => setTimeout(r, 10))
    expect((await cache.listLessons()).map((l) => l.id)).toEqual(['a'])
  })

  it('refuses writes offline with a clear message and changes nothing', async () => {
    cloud.down(true)
    await expect(repo.putLesson(lesson('a'))).rejects.toThrow(OFFLINE_WRITE)
    expect(await cache.listLessons()).toEqual([])
  })

  it('goes straight to the copy when the browser says it is offline', async () => {
    await repo.putLesson(lesson('a'))
    await new Promise((r) => setTimeout(r, 10))
    vi.stubGlobal('navigator', { onLine: false })
    const spy = vi.spyOn(cloud.repo, 'getLesson')
    expect((await repo.getLesson('a'))?.id).toBe('a')
    expect(spy).not.toHaveBeenCalled()
    await expect(repo.deleteLesson('a')).rejects.toThrow(OFFLINE_WRITE)
  })

  it('passes on errors from the server itself', async () => {
    const failing = { ...cache, putLesson: () => Promise.reject(new Error('Quota reached.')) }
    const r = offlineRepo(failing, cache)
    await expect(r.putLesson(lesson('a'))).rejects.toThrow('Quota reached.')
  })
})

describe('isNetworkError', () => {
  it('knows the browsers’ ways of saying the network failed', () => {
    expect(isNetworkError(new TypeError('Failed to fetch'))).toBe(true)
    expect(isNetworkError(new Error('TypeError: Load failed'))).toBe(true)
    expect(isNetworkError(new Error('NetworkError when attempting to fetch resource.'))).toBe(true)
    expect(isNetworkError(new Error('duplicate key'))).toBe(false)
  })
})
