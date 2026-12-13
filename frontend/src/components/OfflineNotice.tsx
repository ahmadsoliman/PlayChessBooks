// SPDX-License-Identifier: GPL-3.0-or-later
// Says so when the device is offline: the library can still be read (lib/offlineRepo.ts), but
// changes and reading new pages need a connection.
import { useSyncExternalStore } from 'react'

function subscribe(fn: () => void) {
  window.addEventListener('online', fn)
  window.addEventListener('offline', fn)
  return () => {
    window.removeEventListener('online', fn)
    window.removeEventListener('offline', fn)
  }
}

const useOnline = () =>
  useSyncExternalStore(
    subscribe,
    () => navigator.onLine,
    () => true,
  )

export function OfflineNotice() {
  if (useOnline()) return null
  return (
    <div
      role="status"
      className="fixed inset-x-0 bottom-3 z-50 mx-auto w-fit max-w-[calc(100%-1.5rem)] rounded-full border border-line bg-surface px-4 py-2 text-center text-sm text-ink shadow-lift"
    >
      You’re offline. Your library can be read; changes need a connection.
    </div>
  )
}
