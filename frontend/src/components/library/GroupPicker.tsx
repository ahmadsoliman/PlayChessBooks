// SPDX-License-Identifier: GPL-3.0-or-later
// Pick a group, or make a new one on the spot (import page, PRD §25.3).
import { useState } from 'react'
import { createGroup } from '../../lib/library'
import type { Group } from '../../types/lesson'
import { NewGroupForm } from './NewGroupForm'

const NEW = '__new__'

export function GroupPicker({
  groups,
  value,
  onChange,
  onCreated,
}: {
  groups: Group[]
  /** Group id, or '' for no group. */
  value: string
  onChange: (id: string) => void
  /** A group was made: the screen adds it to its list. */
  onCreated: (group: Group) => void
}) {
  const [naming, setNaming] = useState(false)
  if (naming)
    return (
      <NewGroupForm
        className="w-full sm:w-auto"
        onCreate={async (name) => {
          const group = await createGroup(name)
          onCreated(group)
          onChange(group.id)
          setNaming(false)
        }}
        onCancel={() => setNaming(false)}
      />
    )
  return (
    <select
      aria-label="Group"
      value={value}
      onChange={(e) => (e.target.value === NEW ? setNaming(true) : onChange(e.target.value))}
      className="rounded-lg border border-line bg-surface px-2 py-1.5"
    >
      <option value="">No group</option>
      {groups.map((g) => (
        <option key={g.id} value={g.id}>
          {g.name}
        </option>
      ))}
      <option value={NEW}>+ New group…</option>
    </select>
  )
}
