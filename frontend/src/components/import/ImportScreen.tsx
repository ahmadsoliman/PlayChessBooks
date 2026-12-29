// SPDX-License-Identifier: GPL-3.0-or-later
// /import: pick the photos of a book lesson (the diagram first, then where its text goes
// on); the review page reads them (PRD §5.1, docs/split-lessons.md).
import { useEffect, useRef, useState } from 'react'
import { isImage, useFileDrop } from '../../hooks/useFileDrop'
import { cropImage, FULL, isFull, type Crop } from '../../lib/crop'
import { setPendingImport } from '../../lib/importSource'
import { listGroups } from '../../lib/library'
import {
  MAX_PARTS,
  moveItem,
  removeItem,
  selectedAfterMove,
  selectedAfterRemove,
} from '../../lib/parts'
import { navigate } from '../../lib/router'
import { wakeServer } from '../../lib/wake'
import type { Group } from '../../types/lesson'
import { Link, TopBar } from '../TopBar'
import { BUTTON } from './ImportFlow'
import { GroupPicker } from '../library/GroupPicker'
import { PartList } from './PartList'
import { PhotoCropper } from './PhotoCropper'

interface Photo {
  file: File
  preview: string
  crop: Crop
}

export function ImportScreen() {
  // The lesson's photos in reading order: the one with the diagram first, then where its
  // text goes on (another column, the next page).
  const [photos, setPhotos] = useState<Photo[]>([])
  const [selected, setSelected] = useState(0)
  const [tooMany, setTooMany] = useState(false)
  const [groups, setGroups] = useState<Group[]>([])
  const [groupId, setGroupId] = useState('')
  const [busy, setBusy] = useState(false)
  // Photos so far, counting those added in this same drop (state catches up after it).
  const count = useRef(0)
  useEffect(() => {
    count.current = photos.length
  }, [photos.length])
  const add = (f: File) => {
    if (count.current >= MAX_PARTS) {
      setTooMany(true)
      return
    }
    const photo = { file: f, preview: URL.createObjectURL(f), crop: FULL }
    setSelected(count.current++)
    setPhotos((ps) => [...ps, photo])
  }
  const { over, dropProps, onInputChange } = useFileDrop(add, { accept: isImage, multiple: true })

  useEffect(() => {
    void wakeServer()
    void listGroups().then(setGroups)
  }, [])
  // Previews still shown when the page goes away; the one handed to the review page is not.
  const handedOver = useRef<string | null>(null)
  const latest = useRef(photos)
  useEffect(() => {
    latest.current = photos
  })
  useEffect(
    () => () =>
      latest.current.forEach((p) => {
        if (p.preview !== handedOver.current) URL.revokeObjectURL(p.preview)
      }),
    [],
  )

  const current = photos[Math.min(selected, photos.length - 1)] as Photo | undefined
  const setCrop = (crop: Crop) =>
    setPhotos((ps) => ps.map((p, i) => (i === selected ? { ...p, crop } : p)))
  const move = (i: number, delta: number) => {
    setSelected((s) => selectedAfterMove(s, i, delta, photos.length))
    setPhotos((ps) => moveItem(ps, i, delta))
  }
  const remove = (i: number) => {
    URL.revokeObjectURL(photos[i].preview)
    setTooMany(false)
    setSelected((s) => selectedAfterRemove(s, i, photos.length))
    setPhotos((ps) => removeItem(ps, i))
  }

  const read = async () => {
    if (!photos.length || busy) return
    setBusy(true)
    const [lead, ...rest] = photos
    const image = await cropImage(lead.file, lead.crop)
    const continuations = await Promise.all(rest.map((p) => cropImage(p.file, p.crop)))
    // The review page owns the first preview URL from here on, and shows it as cropped.
    let shown = lead.preview
    if (image !== lead.file) {
      URL.revokeObjectURL(lead.preview)
      shown = URL.createObjectURL(image)
    }
    handedOver.current = shown
    setPendingImport({
      image,
      preview: shown,
      continuations,
      groupId: groupId || null,
      origin: { kind: 'photo' },
    })
    navigate('/import/review')
  }

  return (
    <div className="min-h-dvh bg-canvas text-ink">
      <TopBar />
      <main className="mx-auto max-w-2xl px-4 pt-6 pb-10 sm:px-5">
        <h1 className="font-book text-3xl font-semibold tracking-tight">Upload a book page</h1>
        <p className="mt-1 text-ink-soft">
          One diagram per lesson. Take each photo straight on, in good light, then crop it to the
          diagram and its text. When the text goes on in another column or on the next page, add
          those photos too, in reading order.
        </p>

        <div
          data-testid="drop-zone"
          {...dropProps}
          className={`mt-4 flex flex-col items-center gap-3 rounded-2xl border-2 border-dashed text-center transition-colors ${
            current ? 'p-4 sm:p-6' : 'p-8'
          } ${over ? 'border-ink bg-marker/20' : 'border-line bg-surface'}`}
        >
          {current ? (
            <>
              <PhotoCropper
                key={current.preview}
                src={current.preview}
                alt={photos.length > 1 ? `Selected page, part ${selected + 1}` : undefined}
                crop={current.crop}
                onChange={setCrop}
              />
              <div className="flex flex-wrap items-center justify-center gap-x-3 gap-y-1 text-sm">
                <p className="text-ink-soft">
                  {selected === 0
                    ? 'Drag the yellow handles so only the diagram and its text are inside.'
                    : 'Drag the yellow handles so only the rest of the lesson is inside.'}
                </p>
                {!isFull(current.crop) && (
                  <button
                    type="button"
                    onClick={() => setCrop(FULL)}
                    className="font-medium text-ink underline decoration-line-strong underline-offset-2 hover:decoration-ink"
                  >
                    Use the whole photo
                  </button>
                )}
              </div>
              {photos.length > 1 && (
                <PartList
                  parts={photos.map((p, i) => ({
                    key: p.preview,
                    url: p.preview,
                    label: i === 0 ? '1 · Diagram' : `${i + 1} · Goes on`,
                  }))}
                  selected={selected}
                  onSelect={setSelected}
                  onMove={move}
                  onRemove={remove}
                />
              )}
            </>
          ) : (
            <p className="text-ink-faint">Drop photos here, or</p>
          )}
          <div className="flex flex-wrap justify-center gap-2">
            <label
              className={`${BUTTON} ${photos.length >= MAX_PARTS ? 'opacity-40' : 'cursor-pointer'}`}
            >
              {photos.length ? 'Take another photo' : 'Take a photo'}
              <input
                type="file"
                accept="image/*"
                capture="environment"
                className="sr-only"
                disabled={photos.length >= MAX_PARTS}
                onChange={onInputChange}
              />
            </label>
            <label
              className={`${BUTTON} ${photos.length >= MAX_PARTS ? 'opacity-40' : 'cursor-pointer'}`}
            >
              {photos.length ? 'Add more photos' : 'Choose photos'}
              <input
                type="file"
                multiple
                accept="image/jpeg,image/png,image/webp,image/heic,image/heif"
                className="sr-only"
                aria-label="Page image"
                disabled={photos.length >= MAX_PARTS}
                onChange={onInputChange}
              />
            </label>
            {photos.length === 1 && (
              <button type="button" className={BUTTON} onClick={() => remove(0)}>
                Remove the photo
              </button>
            )}
          </div>
          {photos.length > 1 && (
            <p className="text-xs text-ink-faint">
              Photo 1 must show the diagram. Use the arrows to put the others in reading order.
            </p>
          )}
          {tooMany && (
            <p role="status" className="text-sm text-ink-soft">
              A lesson can have up to {MAX_PARTS} photos.
            </p>
          )}
        </div>

        <div className="mt-4 flex flex-wrap items-center gap-4 text-sm">
          <div className="flex flex-wrap items-center gap-2">
            <span aria-hidden="true">Group</span>
            <GroupPicker
              groups={groups}
              value={groupId}
              onChange={setGroupId}
              onCreated={(g) => setGroups((gs) => [...gs, g])}
            />
          </div>
          {/* A "Book style" choice comes back here once the server has a second style. */}
        </div>

        <button
          disabled={!photos.length || busy}
          onClick={() => void read()}
          className="mt-4 w-full rounded-full bg-primary px-4 py-3 font-semibold text-on-primary hover:bg-primary-hover disabled:opacity-40"
        >
          {photos.length > 1 ? 'Read the lesson' : 'Read the page'}
        </button>
        <p className="mt-2 text-xs text-ink-faint">
          Only upload pages of books you own or may use, for your own study (see the{' '}
          <Link to="/terms">terms</Link>). The photos are sent to the server, read, and deleted
          right after. It may be sent to Google Gemini when the local reader can't read the text.
        </p>
        <p className="mt-6 text-sm text-ink-soft">
          Have the whole book as a PDF?{' '}
          <Link to="/book" className="font-medium text-ink underline underline-offset-2">
            Open a PDF book
          </Link>{' '}
          and pick lessons from its pages.
        </p>
      </main>
    </div>
  )
}
