// SPDX-License-Identifier: GPL-3.0-or-later
// Where the lesson's text goes on (docs/split-lessons.md): the other parts of a PDF lesson,
// or more photos. A new photo is checked for the text at its top (the end of the lesson,
// before the next diagram or heading); that box is preselected for the reader to confirm.
import { useEffect, useMemo, useState } from 'react'
import { detectRegions, downscale, type PageBox } from '../../lib/api'
import { cropImage, FULL, type Crop } from '../../lib/crop'
import { MAX_PARTS, moveItem, removeItem } from '../../lib/parts'
import { BUTTON, PRIMARY_BUTTON } from './ImportFlow'
import { PartList } from './PartList'
import { PhotoCropper } from './PhotoCropper'

/** A lesson and up to 5 more parts (backend MAX_CONTINUATIONS). */
export const MAX_MORE = MAX_PARTS - 1

interface Props {
  parts: Blob[]
  /** Photos can take more parts here; a PDF lesson's parts come from the book viewer. */
  canAdd: boolean
  onChange: (parts: Blob[]) => void
}

interface Pending {
  file: File
  preview: string
  /** Boxes still to confirm on this photo: the text at the top of each column. */
  boxes: Crop[]
  crop: Crop
  finding: boolean
}

/** Object URLs for the parts, revoked when they change. */
function usePartUrls(parts: Blob[]) {
  const urls = useMemo(() => parts.map((p) => URL.createObjectURL(p)), [parts])
  useEffect(() => () => urls.forEach((u) => URL.revokeObjectURL(u)), [urls])
  return urls
}

/** Every image of the lesson while it is being read: the first part, then the rest. */
export function LessonImages({ preview, parts }: { preview: string; parts: Blob[] }) {
  const urls = usePartUrls(parts)
  return (
    <ul className="flex flex-wrap items-start gap-2" aria-label="The lesson's parts">
      {[preview, ...urls].map((url, i) => (
        <li key={url}>
          <img
            src={url}
            alt={parts.length ? `Part ${i + 1}` : ''}
            className="max-h-40 rounded-lg border border-line bg-white object-contain shadow-lift"
          />
        </li>
      ))}
    </ul>
  )
}

export function MoreParts({ parts, canAdd, onChange }: Props) {
  const [pending, setPending] = useState<Pending | null>(null)
  // More photos chosen at once: each is cropped in turn.
  const [queue, setQueue] = useState<File[]>([])
  const [busy, setBusy] = useState(false)
  const thumbs = usePartUrls(parts)
  const shown = pending?.preview
  useEffect(
    () => () => {
      if (shown) URL.revokeObjectURL(shown)
    },
    [shown],
  )

  if (!canAdd && parts.length === 0) return null

  const choose = async (file: File) => {
    const preview = URL.createObjectURL(file)
    setPending({ file, preview, boxes: [], crop: FULL, finding: true })
    let boxes: Crop[] = []
    try {
      const found = await detectRegions(await downscale(file))
      const lead: PageBox[] = found.leadParts ?? (found.lead ? [found.lead] : [])
      boxes = lead.map((b) => [...b] as Crop)
    } catch {
      // No preselection: the reader crops it by hand.
    }
    setPending((p) =>
      p && p.file === file
        ? { ...p, boxes: boxes.slice(1), crop: boxes[0] ?? FULL, finding: false }
        : p,
    )
  }

  const chooseMany = (files: File[]) => {
    const room = MAX_MORE - parts.length
    const [first, ...rest] = files.slice(0, room)
    if (!first) return
    setQueue(rest)
    void choose(first)
  }

  /** Done with the photo being cropped: the next chosen one, if any. */
  const next = (count: number) => {
    const [file, ...rest] = queue
    setQueue(rest)
    if (file && count < MAX_MORE) void choose(file)
    else {
      setPending(null)
      setQueue([])
    }
  }

  const confirm = async () => {
    if (!pending || busy) return
    setBusy(true)
    try {
      const added = [...parts, await cropImage(pending.file, pending.crop)]
      onChange(added)
      // The text may go on in the next column of the same photo too.
      if (pending.boxes.length && added.length < MAX_MORE)
        setPending({ ...pending, crop: pending.boxes[0], boxes: pending.boxes.slice(1) })
      else next(added.length)
    } finally {
      setBusy(false)
    }
  }

  return (
    <section aria-label="Where the lesson goes on" className="mt-4">
      {parts.length > 0 && (
        <>
          <h3 className="text-sm font-semibold">
            The text goes on in {parts.length} more {parts.length === 1 ? 'part' : 'parts'}
          </h3>
          <div className="mt-2">
            <PartList
              parts={thumbs.map((url, i) => ({ key: url, url, label: `Part ${i + 2}` }))}
              first={2}
              onMove={(i, delta) => onChange(moveItem(parts, i, delta))}
              onRemove={(i) => onChange(removeItem(parts, i))}
            />
          </div>
        </>
      )}

      {pending ? (
        <div className="mt-3 rounded-xl border border-line bg-surface p-3">
          <p className="mb-2 text-sm text-ink-soft" aria-live="polite">
            {pending.finding
              ? 'Looking for where the text goes on…'
              : 'Drag the yellow handles so only the rest of this lesson is inside.'}
          </p>
          <PhotoCropper
            key={pending.preview}
            src={pending.preview}
            alt="Next page"
            crop={pending.crop}
            onChange={(crop) => setPending({ ...pending, crop })}
          />
          <div className="mt-3 flex flex-wrap gap-2">
            <button
              className={PRIMARY_BUTTON}
              disabled={pending.finding || busy}
              onClick={() => void confirm()}
            >
              Add this part
            </button>
            <button className={BUTTON} onClick={() => next(parts.length)}>
              {queue.length ? 'Skip this photo' : 'Cancel'}
            </button>
          </div>
        </div>
      ) : (
        canAdd &&
        parts.length < MAX_MORE && (
          <label className={`${BUTTON} mt-3 inline-block cursor-pointer`}>
            The lesson goes on: add photos
            <input
              type="file"
              accept="image/*"
              multiple
              className="sr-only"
              aria-label="Next page photo"
              onChange={(e) => {
                const files = Array.from(e.target.files ?? [])
                e.target.value = ''
                chooseMany(files)
              }}
            />
          </label>
        )
      )}
    </section>
  )
}
