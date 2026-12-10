// SPDX-License-Identifier: GPL-3.0-or-later
// Start from a board image: drop it, click to choose one, or paste it (PRD §22).
import { useEffect, useState } from 'react'
import { isImage, useFileDrop } from '../../hooks/useFileDrop'
import { ApiError, downscale, ERROR_HELP, readBoard, type BoardRead } from '../../lib/api'

/** A drop zone that reads a board image and hands the position to the editor. */
export function BoardImageDrop({ onRead }: { onRead: (r: BoardRead) => void }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [preview, setPreview] = useState<string | null>(null)

  const read = async (file: File) => {
    setBusy(true)
    setError(null)
    setPreview(URL.createObjectURL(file))
    try {
      onRead(await readBoard(await downscale(file)))
    } catch (e) {
      const err = e instanceof ApiError ? e : new ApiError('NETWORK', 'Could not reach the server.')
      setError(ERROR_HELP[err.code] ?? err.message)
    } finally {
      setBusy(false)
    }
  }
  const { dropProps, onInputChange } = useFileDrop((f) => void read(f), {
    accept: isImage,
    paste: true,
    onReject: () => setError('That file is not an image. Use a JPG, PNG or a screenshot.'),
  })

  // Free the previous preview when a new one replaces it, and on unmount.
  useEffect(() => () => void (preview && URL.revokeObjectURL(preview)), [preview])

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
