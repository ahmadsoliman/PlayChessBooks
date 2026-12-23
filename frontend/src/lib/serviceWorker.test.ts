// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it, vi } from 'vitest'
import { registerServiceWorker } from './serviceWorker'

describe('registerServiceWorker', () => {
  it('registers sw.js and catches a refusal, so it never becomes an unhandled rejection', async () => {
    const refused = Promise.reject(new TypeError('Failed to register a ServiceWorker'))
    const caught = vi.spyOn(refused, 'catch')
    const register = vi.fn().mockReturnValue(refused)
    registerServiceWorker(true, { register } as unknown as ServiceWorkerContainer)
    expect(register).toHaveBeenCalledWith('/sw.js', { scope: '/' })
    expect(caught).toHaveBeenCalledTimes(1)
    await expect(caught.mock.results[0].value).resolves.toBeUndefined()
  })

  it('does nothing when off or when the browser has no service workers', () => {
    const register = vi.fn()
    registerServiceWorker(false, { register } as unknown as ServiceWorkerContainer)
    registerServiceWorker(true, undefined)
    expect(register).not.toHaveBeenCalled()
  })
})
