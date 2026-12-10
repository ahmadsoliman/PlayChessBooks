// SPDX-License-Identifier: GPL-3.0-or-later
// Ask the browser to keep the library (IndexedDB) instead of clearing it when space runs low
// or, in Safari, after 7 days without a visit. The library is the only copy of the lessons.

let asked: Promise<boolean> | null = null

/** Whether the browser has promised to keep this site's storage. Asks once per page load. */
export function keepStorage(): Promise<boolean> {
  const storage = typeof navigator === 'undefined' ? undefined : navigator.storage
  if (!storage?.persist || !storage.persisted) return Promise.resolve(false)
  asked ??= storage
    .persisted()
    .then((yes) => yes || storage.persist())
    .catch(() => false)
  return asked
}

/** Safari on iPhone or iPad, not opened from the home screen: storage can be cleared. */
export function isIosBrowserTab(): boolean {
  if (typeof navigator === 'undefined') return false
  const ios =
    /iPad|iPhone|iPod/.test(navigator.userAgent) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
  const standalone =
    (navigator as Navigator & { standalone?: boolean }).standalone === true ||
    window.matchMedia?.('(display-mode: standalone)').matches
  return ios && !standalone
}

/** Test hook: forget the cached answer. */
export function resetStorageAsk() {
  asked = null
}
