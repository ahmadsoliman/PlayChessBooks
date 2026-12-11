// SPDX-License-Identifier: GPL-3.0-or-later
import { StrictMode, useEffect } from 'react'
import { render, waitFor } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import type { Book } from '../../lib/books'
import type { OpenBook } from '../../lib/pdf'

const detectRegions = vi.fn(async () => ({ regions: [], columns: [], lead: null }))
vi.mock('../../lib/api', () => ({ ApiError: class extends Error {}, detectRegions }))
vi.mock('../../lib/books', () => ({ saveScan: vi.fn(async () => {}) }))
vi.mock('../../lib/pdf', () => ({
  pageTextLayer: vi.fn(async () => ({ runs: [] })),
  looksScanned: () => true,
  forDetection: () => [],
  pageImage: vi.fn(async () => new Blob()),
}))

const { useLessonFinder } = await import('./useLessonFinder')

describe('useLessonFinder', () => {
  it('finds lessons under StrictMode, which mounts effects twice in development', async () => {
    const book = { id: 'b1', pages: {} } as unknown as Book
    const open = { doc: { getPage: async () => ({}) }, pageCount: 2 } as unknown as OpenBook
    const onScan = vi.fn()
    function Viewer() {
      const { want } = useLessonFinder(book, open, onScan)
      useEffect(() => want(1), [want])
      return null
    }
    render(
      <StrictMode>
        <Viewer />
      </StrictMode>,
    )
    await waitFor(() => expect(onScan).toHaveBeenCalledTimes(2))
    expect(detectRegions).toHaveBeenCalledTimes(2)
  })
})
