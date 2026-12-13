// SPDX-License-Identifier: GPL-3.0-or-later
// A lesson's photos in reading order, as thumbnails: pick one, move it earlier or later, or
// take it out. Used on the import page (all the photos) and on the review page (the parts
// after the first).

interface Part {
  key: string
  url: string
  label: string
}

interface Props {
  parts: Part[]
  /** Number of the first thumbnail ("Part 2" on the review page, where part 1 is the board). */
  first?: number
  selected?: number
  onSelect?: (i: number) => void
  onMove: (i: number, delta: number) => void
  onRemove: (i: number) => void
}

const SMALL =
  'flex h-7 w-7 items-center justify-center rounded-full border border-line bg-surface text-xs hover:border-line-strong hover:bg-hover disabled:opacity-30'

export function PartList({ parts, first = 1, selected, onSelect, onMove, onRemove }: Props) {
  return (
    <ol className="flex flex-wrap gap-3" aria-label="Photos in reading order">
      {parts.map((p, i) => {
        const n = first + i
        const name = `part ${n}`
        const isSelected = selected === i
        return (
          <li key={p.key} aria-label={p.label} className="flex flex-col items-center gap-1">
            <button
              type="button"
              onClick={() => onSelect?.(i)}
              disabled={!onSelect}
              aria-pressed={onSelect ? isSelected : undefined}
              aria-label={onSelect ? `Crop ${name}` : undefined}
              className={`rounded-md border-2 bg-white p-0.5 ${
                isSelected ? 'border-ink' : 'border-transparent'
              } ${onSelect ? 'cursor-pointer' : 'cursor-default'}`}
            >
              <img src={p.url} alt={p.label} className="h-24 max-w-32 rounded object-contain" />
            </button>
            <span className="text-xs text-ink-soft">{p.label}</span>
            <div className="flex gap-1">
              <button
                type="button"
                className={SMALL}
                aria-label={`Move ${name} earlier`}
                disabled={i === 0}
                onClick={() => onMove(i, -1)}
              >
                ←
              </button>
              <button
                type="button"
                className={SMALL}
                aria-label={`Move ${name} later`}
                disabled={i === parts.length - 1}
                onClick={() => onMove(i, 1)}
              >
                →
              </button>
              <button
                type="button"
                className={SMALL}
                aria-label={`Remove ${name}`}
                onClick={() => onRemove(i)}
              >
                ✕
              </button>
            </div>
          </li>
        )
      })}
    </ol>
  )
}
