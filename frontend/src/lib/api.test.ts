// SPDX-License-Identifier: GPL-3.0-or-later
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ApiError, waitForJob, type JobView } from './api'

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
