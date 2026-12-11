// SPDX-License-Identifier: GPL-3.0-or-later
// /import: pick a photo of a book page; the review page reads it (PRD §5.1).
import { useEffect, useMemo, useState } from 'react'
import { isImage, useFileDrop } from '../../hooks/useFileDrop'
import { cropImage, FULL, isFull, type Crop } from '../../lib/crop'
import { setPendingImport } from '../../lib/importSource'
import { listGroups } from '../../lib/library'
import { navigate } from '../../lib/router'
import type { Group } from '../../types/lesson'
import { Link, TopBar } from '../TopBar'
import { BUTTON } from './ImportFlow'
import { PhotoCropper } from './PhotoCropper'

export function ImportScreen() {
  const [file, setFile] = useState<File | null>(null)
  const [groups, setGroups] = useState<Group[]>([])
  const [groupId, setGroupId] = useState('')
  const [crop, setCrop] = useState<Crop>(FULL)
  const [busy, setBusy] = useState(false)
  const choose = (f: File) => {
    setFile(f)
    setCrop(FULL)
  }
  const { over, dropProps, onInputChange } = useFileDrop(choose, { accept: isImage })

  useEffect(() => {
    void listGroups().then(setGroups)
  }, [])
  const preview = useMemo(() => (file ? URL.createObjectURL(file) : null), [file])

  const read = async () => {
    if (!file || !preview || busy) return
    setBusy(true)
    const image = await cropImage(file, crop)
    // The review page owns the preview URL from here on, and shows the photo as cropped.
    let shown = preview
    if (image !== file) {
      URL.revokeObjectURL(preview)
      shown = URL.createObjectURL(image)
    }
    setPendingImport({ image, preview: shown, groupId: groupId || null, origin: { kind: 'photo' } })
    navigate('/import/review')
  }

  return (
    <div className="min-h-dvh bg-canvas text-ink">
      <TopBar />
      <main className="mx-auto max-w-2xl px-4 pt-6 pb-10 sm:px-5">
        <h1 className="font-book text-3xl font-semibold tracking-tight">Import a book page</h1>
        <p className="mt-1 text-ink-soft">
          One diagram per photo. Take it straight on, in good light, then crop it to the diagram and
          its text.
        </p>

        <div
          data-testid="drop-zone"
          {...dropProps}
          className={`mt-4 flex flex-col items-center gap-3 rounded-2xl border-2 border-dashed text-center transition-colors ${
            preview ? 'p-4 sm:p-6' : 'p-8'
          } ${over ? 'border-ink bg-marker/20' : 'border-line bg-surface'}`}
        >
          {preview ? (
            <>
              <PhotoCropper key={preview} src={preview} crop={crop} onChange={setCrop} />
              <div className="flex flex-wrap items-center justify-center gap-x-3 gap-y-1 text-sm">
                <p className="text-ink-soft">
                  Drag the yellow handles so only the diagram and its text are inside.
                </p>
                {!isFull(crop) && (
                  <button
                    type="button"
                    onClick={() => setCrop(FULL)}
                    className="font-medium text-ink underline decoration-line-strong underline-offset-2 hover:decoration-ink"
                  >
                    Use the whole photo
                  </button>
                )}
              </div>
            </>
          ) : (
            <p className="text-ink-faint">Drop a photo here, or</p>
          )}
          <div className="flex flex-wrap justify-center gap-2">
            <label className={`${BUTTON} cursor-pointer`}>
              Take a photo
              <input
                type="file"
                accept="image/*"
                capture="environment"
                className="sr-only"
                onChange={onInputChange}
              />
            </label>
            <label className={`${BUTTON} cursor-pointer`}>
              {file ? 'Choose another file' : 'Choose a file'}
              <input
                type="file"
                accept="image/jpeg,image/png,image/webp,image/heic,image/heif"
                className="sr-only"
                aria-label="Page image"
                onChange={onInputChange}
              />
            </label>
          </div>
        </div>

        <div className="mt-4 flex flex-wrap items-center gap-4 text-sm">
          <label className="flex items-center gap-2">
            Group
            <select
              value={groupId}
              onChange={(e) => setGroupId(e.target.value)}
              className="rounded-lg border border-line bg-surface px-2 py-1.5"
            >
              <option value="">No group</option>
              {groups.map((g) => (
                <option key={g.id} value={g.id}>
                  {g.name}
                </option>
              ))}
            </select>
          </label>
          {/* A "Book style" choice comes back here once the server has a second style. */}
        </div>

        <button
          disabled={!file || busy}
          onClick={() => void read()}
          className="mt-4 w-full rounded-full bg-primary px-4 py-3 font-semibold text-on-primary hover:bg-primary-hover disabled:opacity-40"
        >
          Read the page
        </button>
        <p className="mt-2 text-xs text-ink-faint">
          The photo is sent to the server, read, and deleted right after. It may be sent to Google
          Gemini when the local reader can't read the text.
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
