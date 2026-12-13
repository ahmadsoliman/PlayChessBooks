// SPDX-License-Identifier: GPL-3.0-or-later
// Dropping, choosing and pasting a file, shared by every upload on the site: book page
// photos, board images and PDF books. Each screen draws its own drop zone.
import { useEffect, useRef, useState, type ChangeEvent, type DragEvent } from 'react'

export type Accept = (file: File) => boolean

export const isImage: Accept = (f) => f.type.startsWith('image/')
export const isPdf: Accept = (f) =>
  f.type === 'application/pdf' || f.name.toLowerCase().endsWith('.pdf')

/** The files in a drop or paste that `accept` allows, in order. */
export function filesIn(
  items: DataTransferItemList | FileList | undefined | null,
  accept: Accept,
): File[] {
  if (!items) return []
  const out: File[] = []
  for (const item of Array.from<DataTransferItem | File>(items)) {
    const file = item instanceof File ? item : item.kind === 'file' ? item.getAsFile() : null
    if (file && accept(file)) out.push(file)
  }
  return out
}

/** The first file in a drop or paste that `accept` allows. */
export function fileIn(
  items: DataTransferItemList | FileList | undefined | null,
  accept: Accept,
): File | undefined {
  return filesIn(items, accept)[0]
}

interface Options {
  accept: Accept
  /** Also take a file pasted anywhere on the page (not into a text field). */
  paste?: boolean
  /** Called with a file that `accept` refused, so the screen can say why. */
  onReject?: (file: File) => void
  /** Take every accepted file of a drop or choice (in order), not just the first. */
  multiple?: boolean
}

export function useFileDrop(
  onFile: (file: File) => void,
  { accept, paste, onReject, multiple }: Options,
) {
  const [over, setOver] = useState(false)
  const depth = useRef(0) // dragenter/leave also fire for children
  const latest = useRef({ onFile, accept, onReject, multiple })
  useEffect(() => {
    latest.current = { onFile, accept, onReject, multiple }
  })

  const take = (files: DataTransferItemList | FileList | undefined | null) => {
    const { accept, onFile, onReject, multiple } = latest.current
    const found = filesIn(files, accept)
    if (found.length) (multiple ? found : found.slice(0, 1)).forEach((f) => onFile(f))
    else if (files?.length) {
      const first = files[0]
      const f = first instanceof File ? first : (first as DataTransferItem).getAsFile?.()
      if (f) onReject?.(f)
    }
  }

  useEffect(() => {
    if (!paste) return
    const onPaste = (e: ClipboardEvent) => {
      const target = e.target as HTMLElement | null
      if (target?.closest('input, textarea, [contenteditable="true"]')) return
      const found = filesIn(e.clipboardData?.items, latest.current.accept)
      if (found.length) {
        e.preventDefault()
        ;(latest.current.multiple ? found : found.slice(0, 1)).forEach((f) =>
          latest.current.onFile(f),
        )
      }
    }
    document.addEventListener('paste', onPaste)
    return () => document.removeEventListener('paste', onPaste)
  }, [paste])

  const dropProps = {
    'data-over': over,
    onDragEnter: (e: DragEvent) => {
      e.preventDefault()
      depth.current++
      setOver(true)
    },
    onDragOver: (e: DragEvent) => {
      e.preventDefault()
      e.dataTransfer.dropEffect = 'copy'
    },
    onDragLeave: () => {
      depth.current = Math.max(0, depth.current - 1)
      if (!depth.current) setOver(false)
    },
    onDrop: (e: DragEvent) => {
      e.preventDefault()
      depth.current = 0
      setOver(false)
      take(e.dataTransfer.files)
    },
  }

  /** For `<input type="file" onChange>`; choosing the same file again still works. */
  const onInputChange = (e: ChangeEvent<HTMLInputElement>) => {
    take(e.target.files)
    e.target.value = ''
  }

  return { over, dropProps, onInputChange }
}
