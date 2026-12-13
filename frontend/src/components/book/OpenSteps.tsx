// SPDX-License-Identifier: GPL-3.0-or-later
// What is happening while a PDF book opens: each step, the one running now, and how far an
// upload or download got.

export interface OpenStep {
  id: string
  label: string
  /** Shown under a finished or running step, e.g. "212 pages" or "12.4 of 40.0 MB". */
  detail?: string
  /** 0 to 1 when the running step knows how far it got. */
  share?: number
}

export function OpenSteps({ steps, current }: { steps: OpenStep[]; current: string }) {
  const at = steps.findIndex((s) => s.id === current)
  const now = steps[at]
  return (
    <div data-testid="open-steps" className="w-full max-w-sm text-left">
      <p role="status" aria-live="polite" className="sr-only">
        {now
          ? `${now.label}${now.share !== undefined ? `, ${Math.round(now.share * 100)}%` : ''}`
          : ''}
      </p>
      <ol className="flex flex-col gap-2.5">
        {steps.map((s, i) => {
          const state = i < at ? 'done' : i === at ? 'now' : 'todo'
          return (
            <li key={s.id} data-state={state} className="flex items-start gap-3">
              <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center">
                {state === 'done' ? (
                  <span
                    aria-hidden
                    className="text-sm font-bold text-green-700 dark:text-green-400"
                  >
                    ✓
                  </span>
                ) : state === 'now' ? (
                  <span
                    aria-hidden
                    className="h-4 w-4 animate-spin rounded-full border-2 border-ink border-t-transparent motion-reduce:animate-none"
                  />
                ) : (
                  <span aria-hidden className="h-2 w-2 rounded-full bg-line-strong" />
                )}
              </span>
              <span className="min-w-0 flex-1">
                <span
                  className={`block text-sm ${
                    state === 'now'
                      ? 'font-semibold text-ink'
                      : state === 'done'
                        ? 'text-ink-soft'
                        : 'text-ink-faint'
                  }`}
                >
                  {s.label}
                  {state === 'now' && s.share !== undefined && (
                    <span className="ml-1 font-normal tabular-nums text-ink-soft">
                      {Math.round(s.share * 100)}%
                    </span>
                  )}
                </span>
                {s.detail && state !== 'todo' && (
                  <span className="block text-xs tabular-nums text-ink-soft">{s.detail}</span>
                )}
                {state === 'now' && s.share !== undefined && (
                  <span
                    role="progressbar"
                    aria-label={s.label}
                    aria-valuemin={0}
                    aria-valuemax={100}
                    aria-valuenow={Math.round(s.share * 100)}
                    className="mt-1.5 block h-1.5 overflow-hidden rounded-full bg-line-soft"
                  >
                    <span
                      className="block h-full rounded-full bg-ink transition-[width] duration-200"
                      style={{ width: `${Math.max(2, s.share * 100)}%` }}
                    />
                  </span>
                )}
              </span>
            </li>
          )
        })}
      </ol>
    </div>
  )
}
