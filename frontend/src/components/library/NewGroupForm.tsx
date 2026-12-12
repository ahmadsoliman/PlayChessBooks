// SPDX-License-Identifier: GPL-3.0-or-later
// Name a new group inline: Create or Cancel (Esc). Used in the library and on the import page.
import { useState } from 'react'

const BUTTON =
  'rounded-full border border-line bg-surface px-3 py-2 text-sm font-medium whitespace-nowrap hover:border-line-strong hover:bg-hover'

export function NewGroupForm({
  onCreate,
  onCancel,
  className = '',
}: {
  onCreate: (name: string) => Promise<void>
  onCancel: () => void
  className?: string
}) {
  const [name, setName] = useState('')
  const [busy, setBusy] = useState(false)
  return (
    <form
      className={`flex items-center gap-1.5 ${className}`}
      data-testid="new-group-form"
      onSubmit={async (e) => {
        e.preventDefault()
        if (!name.trim() || busy) return
        setBusy(true)
        try {
          await onCreate(name.trim())
        } finally {
          setBusy(false)
        }
      }}
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          e.preventDefault()
          onCancel()
        }
      }}
    >
      <input
        autoFocus
        aria-label="Group name"
        placeholder="Group name"
        value={name}
        onChange={(e) => setName(e.target.value)}
        className="min-w-0 flex-1 rounded-full border border-line bg-surface px-3 py-2 text-sm placeholder:text-ink-faint"
      />
      <button
        className="rounded-full bg-primary px-3 py-2 text-sm font-semibold text-on-primary hover:bg-primary-hover disabled:opacity-50"
        type="submit"
        disabled={!name.trim() || busy}
      >
        Create
      </button>
      <button className={BUTTON} type="button" onClick={onCancel}>
        Cancel
      </button>
    </form>
  )
}
