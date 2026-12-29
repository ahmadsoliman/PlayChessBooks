// SPDX-License-Identifier: GPL-3.0-or-later
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const auth = vi.hoisted(() => ({ token: 'jwt' as string | null }))
const plan = vi.hoisted(() => ({ allowed: true }))
vi.mock('./auth', () => ({ accessToken: async () => auth.token }))
vi.mock('./paywall', () => ({ lessonsAllowed: () => plan.allowed }))

const fetchMock = vi.fn()
/** The module with nothing remembered from the test before. */
const load = async () => {
  vi.resetModules()
  return (await import('./wake')).wakeServer
}

beforeEach(() => {
  auth.token = 'jwt'
  plan.allowed = true
  vi.useFakeTimers()
  fetchMock.mockReset().mockResolvedValue(new Response('{}'))
  vi.stubGlobal('fetch', fetchMock)
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('wakeServer', () => {
  it('asks the server to start, at most once a minute', async () => {
    const wake = await load()
    await wake()
    await wake()
    expect(fetchMock.mock.calls.map(([url]) => url)).toEqual(['/api/v1/health?wake=1'])
    vi.advanceTimersByTime(61_000)
    await wake()
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })

  it('asks for nobody who could not read a page anyway', async () => {
    const wake = await load()
    plan.allowed = false
    await wake()
    plan.allowed = true
    auth.token = null
    await wake()
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('stays quiet when the server cannot be reached', async () => {
    fetchMock.mockRejectedValue(new TypeError('Failed to fetch'))
    await expect((await load())()).resolves.toBeUndefined()
  })
})
