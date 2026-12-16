// SPDX-License-Identifier: GPL-3.0-or-later
// Placeholder rows shown while the library loads, shaped like a group of lesson cards so the
// page doesn't jump when the lessons arrive. It fades in after a short delay, so a fast load
// shows nothing at all.

const CARDS = 4

export function LibrarySkeleton() {
  return (
    <div
      role="status"
      aria-live="polite"
      aria-busy="true"
      className="library-skeleton mt-8 p-2"
      data-testid="library-loading"
    >
      <span className="sr-only">Loading your lessons…</span>
      <div aria-hidden="true" className="motion-safe:animate-pulse">
        <div className="mb-3 flex items-center gap-2">
          <div className="size-8 rounded-full bg-sunken" />
          <div className="h-6 w-44 rounded-full bg-sunken" />
          <div className="h-5 w-8 rounded-full bg-sunken" />
        </div>
        <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
          {Array.from({ length: CARDS }, (_, i) => (
            <li
              key={i}
              className={`flex-col rounded-xl border border-line-soft bg-surface p-1.5 ${
                i >= 2 ? 'hidden sm:flex' : 'flex'
              } ${i >= 3 ? 'sm:hidden lg:flex' : ''}`}
            >
              <div className="aspect-square w-full rounded-lg bg-sunken" />
              <div className="flex flex-col gap-2 px-1.5 pt-3 pb-1.5">
                <div className="h-4 w-4/5 rounded-full bg-sunken" />
                <div className="h-3 w-1/2 rounded-full bg-sunken" />
              </div>
            </li>
          ))}
        </ul>
      </div>
    </div>
  )
}
