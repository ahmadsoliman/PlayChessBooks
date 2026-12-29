// SPDX-License-Identifier: GPL-3.0-or-later
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { Env } from '../src/env'
import { onCron } from '../src/sources/uptime'

afterEach(() => vi.unstubAllGlobals())

describe('onCron', () => {
  it('checks the website and never the API, which would wake Cloud Run', async () => {
    const fetchMock = vi.fn(async (_url: string) => new Response('ok'))
    vi.stubGlobal('fetch', fetchMock)
    const run = vi.fn(async () => ({}))
    const DB = { prepare: () => ({ bind: () => ({ run }) }) }
    const env = { DB, SITE_URL: 'https://site.example/' } as unknown as Env
    // A whole day of runs, the top of each hour included.
    for (let m = 0; m < 24 * 60; m += 5) await onCron(env, new Date(Date.UTC(2026, 11, 29, 0, m)))
    expect(new Set(fetchMock.mock.calls.map((c) => c[0]))).toEqual(new Set(['https://site.example/']))
    expect(fetchMock).toHaveBeenCalledTimes(288)
  })
})
