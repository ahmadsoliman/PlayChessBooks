// SPDX-License-Identifier: GPL-3.0-or-later
// Start from a board image: take a photo, drop one, choose one, or paste it, then crop it to
// the board before it is read (PRD §22, §25.3). The crop frame is the page import's.
import { useEffect, useMemo, useState } from 'react'
import { isImage, useFileDrop } from '../../hooks/useFileDrop'
import { ApiError, downscale, ERROR_HELP, readBoard, type BoardRead } from '../../lib/api'
import { cropImage, FULL, isFull, type Crop } from '../../lib/crop'
import { wakeServer } from '../../lib/wake'
import { PhotoCropper } from '../import/PhotoCropper'

const BUTTON =
  'inline-flex cursor-pointer items-center justify-center gap-1.5 rounded-full border border-line bg-surface px-3.5 py-2 text-sm font-medium whitespace-nowrap hover:border-line-strong hover:bg-hover has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-ink'
const PRIMARY =
  'inline-flex items-center justify-center rounded-full bg-primary px-4 py-2 text-sm font-semibold text-on-primary shadow-lift hover:bg-primary-hover disabled:opacity-50'

/** "Take a photo": the phone's camera (a file picker where there is no camera). */
function CameraButton({ onFile, disabled }: { onFile: (f: File) => void; disabled?: boolean }) {
  return (
    <label className={BUTTON}>
      <span aria-hidden="true">📷</span> Take a photo
      <input
        type="file"
        accept="image/*"
        capture="environment"
        className="sr-only"
        aria-label="Take a photo of a board"
        disabled={disabled}
        onChange={(e) => {
          const f = e.target.files?.[0]
          if (f) onFile(f)
          e.target.value = ''
        }}
      />
    </label>
  )
}

/** A drop zone that reads a board image and hands the position to the editor. */
export function BoardImageDrop({ onRead }: { onRead: (r: BoardRead) => void }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [preview, setPreview] = useState<string | null>(null)
  // A picked image waits in the crop frame until "Read the board".
  const [picked, setPicked] = useState<File | null>(null)
  const [crop, setCrop] = useState<Crop>(FULL)
  const pickedUrl = useMemo(() => (picked ? URL.createObjectURL(picked) : null), [picked])
  useEffect(() => () => void (pickedUrl && URL.revokeObjectURL(pickedUrl)), [pickedUrl])

  const pick = (file: File) => {
    setError(null)
    setCrop(FULL)
    setPicked(file)
    void wakeServer()
  }

  const read = async () => {
    if (!picked) return
    setBusy(true)
    setError(null)
    try {
      const image = await cropImage(picked, crop)
      setPreview(URL.createObjectURL(image))
      setPicked(null)
      onRead(await readBoard(await downscale(image)))
    } catch (e) {
      const err = e instanceof ApiError ? e : new ApiError('NETWORK', 'Could not reach the server.')
      setError(ERROR_HELP[err.code] ?? err.message)
    } finally {
      setBusy(false)
    }
  }
  const { dropProps, onInputChange } = useFileDrop(pick, {
    accept: isImage,
    paste: true,
    onReject: () => setError('That file is not an image. Use a JPG, PNG or a screenshot.'),
  })

  // Free the previous preview when a new one replaces it, and on unmount.
  useEffect(() => () => void (preview && URL.revokeObjectURL(preview)), [preview])

  if (picked && pickedUrl)
    return (
      <div
        className="flex flex-col gap-3 rounded-2xl border border-line bg-surface p-3"
        data-testid="board-crop"
      >
        <p className="font-book text-base font-semibold text-ink">Crop to the board</p>
        <PhotoCropper
          key={pickedUrl}
          src={pickedUrl}
          crop={crop}
          onChange={setCrop}
          alt="Selected board image"
        />
        <p className="text-sm text-ink-soft">
          Drag the yellow handles so only the board is inside, with a little margin.
          {!isFull(crop) && (
            <>
              {' '}
              <button
                type="button"
                onClick={() => setCrop(FULL)}
                className="font-medium text-ink underline decoration-line-strong underline-offset-2 hover:decoration-ink"
              >
                Use the whole image
              </button>
            </>
          )}
        </p>
        <div className="flex flex-wrap gap-2">
          <button type="button" className={PRIMARY} onClick={() => void read()}>
            Read the board
          </button>
          <button type="button" className={BUTTON} onClick={() => setPicked(null)}>
            Cancel
          </button>
        </div>
      </div>
    )

  return (
    <div className="flex flex-col gap-2">
      <label
        data-testid="board-drop"
        aria-busy={busy}
        className="drop-zone group relative flex cursor-pointer items-center gap-4 rounded-2xl border-2 border-dashed border-rule bg-surface p-4 transition-colors hover:border-ink-soft has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-ink"
        {...dropProps}
      >
        <span
          aria-hidden="true"
          className="relative flex h-16 w-16 shrink-0 items-center justify-center overflow-hidden rounded-xl bg-page ring-1 ring-rule"
        >
          {preview ? (
            <img
              src={preview}
              alt=""
              className={`h-full w-full object-cover ${busy ? 'opacity-50' : ''}`}
            />
          ) : (
            <svg viewBox="0 0 32 32" className="h-9 w-9 text-ink-soft">
              {/* a small diagram with an arrow coming up into it */}
              <path
                fill="currentColor"
                opacity=".25"
                d="M4 4h6v6H4zM16 4h6v6h-6zM10 10h6v6h-6zM22 10h6v6h-6zM4 16h6v6H4zM16 16h6v6h-6zM10 22h6v6h-6zM22 22h6v6h-6z"
              />
              <rect
                x="4"
                y="4"
                width="24"
                height="24"
                rx="1"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.5"
              />
              <path
                d="M16 23V12m-4.5 4.5L16 12l4.5 4.5"
                fill="none"
                stroke="var(--color-ink)"
                strokeWidth="2.25"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          )}
          {busy && (
            <span className="absolute inset-0 m-auto h-6 w-6 animate-spin rounded-full border-2 border-ink border-t-transparent motion-reduce:animate-none" />
          )}
        </span>
        <span className="flex min-w-0 flex-col gap-0.5">
          <span className="font-book text-base font-semibold text-ink">
            {busy
              ? 'Reading the board…'
              : preview
                ? 'Use another board image'
                : 'Start from a board image'}
          </span>
          <span className="text-sm leading-snug text-ink-soft">
            {busy ? (
              'This takes a few seconds.'
            ) : (
              <>
                Drop a photo or screenshot of a diagram here, or{' '}
                <span className="font-medium text-ink underline decoration-marker decoration-2 underline-offset-2 group-hover:decoration-4">
                  choose a file
                </span>
                . You can also paste one.
              </>
            )}
          </span>
        </span>
        <input
          type="file"
          accept="image/*"
          aria-label="Board image"
          className="sr-only"
          disabled={busy}
          onChange={onInputChange}
        />
      </label>
      <div className="flex flex-wrap items-center gap-2">
        <CameraButton onFile={pick} disabled={busy} />
        <span className="text-xs text-ink-faint">You can crop the image before it is read.</span>
      </div>
      {error && (
        <p
          role="status"
          className="rounded-md border-l-4 border-red-500 bg-surface px-3 py-2 text-red-800"
        >
          {error}
        </p>
      )}
    </div>
  )
}
