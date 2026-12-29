// SPDX-License-Identifier: GPL-3.0-or-later
// "Open the PDF" of a free book, for signed-in readers: puts the book in their library the first
// time, then opens its pages.
import { useState } from 'react'
import { bookPath } from '../../lib/importSource'
import { navigate } from '../../lib/router'

export function OpenPdfButton({
  slug,
  className,
  label = 'Open the PDF',
}: {
  slug: string
  className: string
  label?: string
}) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const open = async () => {
    setBusy(true)
    setError(null)
    try {
      const { openLibraryBook } = await import('../../lib/freeLibrary')
      const book = await openLibraryBook(slug)
      navigate(bookPath(book.id, book.lastPage))
    } catch (e) {
      setError(e instanceof Error ? e.message : 'This book can’t be loaded right now.')
      setBusy(false)
    }
  }
  return (
    <>
      <button type="button" disabled={busy} onClick={() => void open()} className={className}>
        {busy ? 'Opening…' : label}
      </button>
      {error && (
        <p role="alert" className="w-full text-sm text-red-800">
          {error}
        </p>
      )}
    </>
  )
}
