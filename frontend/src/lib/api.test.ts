// SPDX-License-Identifier: GPL-3.0-or-later
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ApiError, extractAndWait, waitForJob, type JobView } from './api'

const ok = (body: JobView) => new Response(JSON.stringify(body), { status: 200 })

afterEach(() => vi.unstubAllGlobals())

describe('waitForJob', () => {
  it('rides out a failed poll and returns the finished job', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(ok({ status: 'running', step: 'text' }))
      .mockRejectedValueOnce(new TypeError('Failed to fetch'))
      .mockResolvedValueOnce(new Response('', { status: 502 }))
      .mockResolvedValueOnce(ok({ status: 'done' }))
    vi.stubGlobal('fetch', fetchMock)
    const steps: string[] = []
    const job = await waitForJob('j1', (j) => steps.push(j.status), undefined, 1, 1000)
    expect(job.status).toBe('done')
    expect(steps).toEqual(['running', 'done'])
    expect(fetchMock).toHaveBeenCalledTimes(4)
  })

  it('asks again at once after news, with the step it shows', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(ok({ status: 'running', step: 'layout' }))
      .mockResolvedValueOnce(ok({ status: 'running', step: 'text' }))
      .mockResolvedValueOnce(ok({ status: 'done' }))
    vi.stubGlobal('fetch', fetchMock)
    // A pause after either answer would last a minute and fail the test.
    const job = await waitForJob('j1', () => {}, undefined, 60_000)
    expect(job.status).toBe('done')
    expect(fetchMock.mock.calls.map(([url]) => String(url).split('/').pop())).toEqual([
      'j1',
      'j1?step=layout',
      'j1?step=text',
    ])
  })

  it('stops at once when it is cancelled while the server holds the answer', async () => {
    const held = (_url: string, init: RequestInit) =>
      new Promise<Response>((_, reject) => {
        init.signal?.addEventListener('abort', () => reject(new DOMException('', 'AbortError')))
      })
    vi.stubGlobal('fetch', vi.fn(held))
    const cancel = new AbortController()
    const waiting = waitForJob('j1', () => {}, cancel.signal, 60_000)
    setTimeout(() => cancel.abort(), 10)
    await expect(waiting).rejects.toMatchObject({ name: 'AbortError' })
  })

  it('gives up when the server stays unreachable past the grace time', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('Failed to fetch')))
    await expect(waitForJob('j1', () => {}, undefined, 1, 20)).rejects.toMatchObject({
      code: 'NETWORK',
    })
  })

  it('stops at once when the job has expired', async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response('', { status: 404 }))
    vi.stubGlobal('fetch', fetchMock)
    await expect(waitForJob('j1', () => {}, undefined, 1, 1000)).rejects.toBeInstanceOf(ApiError)
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })
})

describe('extractAndWait', () => {
  it('sends the page again once when the server lost the reading', async () => {
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValueOnce(new Response('', { status: 404 }))
        .mockResolvedValueOnce(ok({ status: 'done' })),
    )
    const start = vi.fn().mockResolvedValueOnce('j1').mockResolvedValueOnce('j2')
    const job = await extractAndWait(start, () => {}, undefined, { intervalMs: 1 })
    expect(job.status).toBe('done')
    expect(start).toHaveBeenCalledTimes(2)
  })

  it('gives up when the reading is lost twice', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('', { status: 404 })))
    const start = vi.fn().mockResolvedValue('j')
    await expect(
      extractAndWait(start, () => {}, undefined, { intervalMs: 1 }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' })
    expect(start).toHaveBeenCalledTimes(2)
  })

  it('does not send a re-read again: it works only once', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('', { status: 404 })))
    const start = vi.fn().mockResolvedValue('j')
    await expect(
      extractAndWait(start, () => {}, undefined, { intervalMs: 1, resend: false }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' })
    expect(start).toHaveBeenCalledTimes(1)
  })

  it('waits while the account is busy, then starts', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(ok({ status: 'done' })))
    const start = vi
      .fn()
      .mockRejectedValueOnce(new ApiError('BUSY', 'busy'))
      .mockRejectedValueOnce(new ApiError('BUSY', 'busy'))
      .mockResolvedValueOnce('j1')
    const job = await extractAndWait(start, () => {}, undefined, { busyWaitMs: 1, intervalMs: 1 })
    expect(job.status).toBe('done')
    expect(start).toHaveBeenCalledTimes(3)
  })

  it('stops waiting for a busy account after the last retry', async () => {
    const start = vi.fn().mockRejectedValue(new ApiError('BUSY', 'busy'))
    await expect(
      extractAndWait(start, () => {}, undefined, { busyRetries: 2, busyWaitMs: 1 }),
    ).rejects.toMatchObject({ code: 'BUSY' })
    expect(start).toHaveBeenCalledTimes(3)
  })

  it('does not send again for other errors', async () => {
    const start = vi.fn().mockRejectedValue(new ApiError('RATE_LIMITED', 'slow down'))
    await expect(extractAndWait(start, () => {})).rejects.toMatchObject({ code: 'RATE_LIMITED' })
    expect(start).toHaveBeenCalledTimes(1)
  })
})
