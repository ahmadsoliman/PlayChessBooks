// SPDX-License-Identifier: GPL-3.0-or-later
import { StrictMode, useEffect } from 'react'
import { render, waitFor } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import type { Book } from '../../lib/books'
import type { OpenBook } from '../../lib/pdf'

const detectRegions = vi.fn(async () => ({ regions: [], columns: [], lead: null }))
vi.mock('../../lib/api', () => ({ ApiError: class extends Error {}, detectRegions }))
vi.mock('../../lib/books', async (original) => ({
  ...(await original<typeof import('../../lib/books')>()),
  saveScan: vi.fn(async () => {}),
}))
vi.mock('../../lib/pdf', () => ({
  pageTextLayer: vi.fn(async () => ({ runs: [] })),
  looksScanned: () => true,
  forDetection: () => [],
  pageImage: vi.fn(async () => new Blob()),
}))

const { useLessonFinder } = await import('./useLessonFinder')
const { RULES } = await import('../../lib/books')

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

  it('looks once more at pages found with older rules, only when the reader asked', async () => {
    detectRegions.mockClear()
    const pages = { 1: { regions: [], lead: null }, 2: { regions: [], lead: null, rules: RULES } }
    const book = { id: 'b1', pages } as unknown as Book
    const open = { doc: { getPage: async () => ({}) }, pageCount: 2 } as unknown as OpenBook
    const onScan = vi.fn()
    let finder: ReturnType<typeof useLessonFinder>
    function Viewer() {
      finder = useLessonFinder(book, open, onScan)
      return null
    }
    render(<Viewer />)
    finder!.want(1)
    expect(detectRegions).not.toHaveBeenCalled()
    finder!.again({ ...book, rules: RULES })
    finder!.want(1)
    await waitFor(() => expect(onScan).toHaveBeenCalledTimes(1))
    expect(onScan).toHaveBeenCalledWith(1, expect.objectContaining({ rules: RULES }))
  })
})
