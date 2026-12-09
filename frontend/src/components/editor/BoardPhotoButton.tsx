// SPDX-License-Identifier: GPL-3.0-or-later
import { useState } from 'react'
import { ApiError, downscale, ERROR_HELP, readBoard, type BoardRead } from '../../lib/api'

/** "Read a board photo": upload or take a photo, read the board, hand it to the editor. */
export function BoardPhotoButton({ onRead }: { onRead: (r: BoardRead) => void }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const read = async (file: File | undefined) => {
    if (!file) return
    setBusy(true)
    setError(null)
    try {
      onRead(await readBoard(await downscale(file)))
    } catch (e) {
      const err = e instanceof ApiError ? e : new ApiError('NETWORK', 'Could not reach the server.')
      setError(ERROR_HELP[err.code] ?? err.message)
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className="flex flex-col gap-1">
      <label className="w-fit cursor-pointer rounded-md border border-stone-300 bg-white px-3 py-1.5 hover:bg-stone-100">
        {busy ? 'Reading the board…' : '📷 Read a board photo'}
        <input
          type="file"
          accept="image/*"
          aria-label="Board photo"
          className="sr-only"
          disabled={busy}
          onChange={(e) => void read(e.target.files?.[0])}
        />
      </label>
      {error && (
        <p role="status" className="text-red-700">
          {error}
        </p>
      )}
    </div>
  )
}
