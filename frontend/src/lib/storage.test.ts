// SPDX-License-Identifier: GPL-3.0-or-later
import { afterEach, describe, expect, it, vi } from 'vitest'
import { keepStorage, resetStorageAsk } from './storage'

afterEach(() => {
  vi.unstubAllGlobals()
  resetStorageAsk()
})

const stubStorage = (persisted: boolean, grant: boolean) => {
  const persist = vi.fn().mockResolvedValue(grant)
  vi.stubGlobal('navigator', {
    ...navigator,
    storage: { persisted: vi.fn().mockResolvedValue(persisted), persist },
  })
  return persist
}

describe('keepStorage', () => {
  it('asks the browser to keep the library once', async () => {
    const persist = stubStorage(false, true)
    expect(await keepStorage()).toBe(true)
    expect(await keepStorage()).toBe(true)
    expect(persist).toHaveBeenCalledTimes(1)
  })

  it('does not ask again when storage is already kept', async () => {
    const persist = stubStorage(true, true)
    expect(await keepStorage()).toBe(true)
    expect(persist).not.toHaveBeenCalled()
  })

  it('answers false where the browser has no storage manager', async () => {
    vi.stubGlobal('navigator', { ...navigator, storage: undefined })
    expect(await keepStorage()).toBe(false)
  })
})
