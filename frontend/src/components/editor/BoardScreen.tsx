// SPDX-License-Identifier: GPL-3.0-or-later
// /board: set up a position, then open it in Explore or Play vs computer (PRD §5.4).
import { useEffect, useState } from 'react'
import { buildFen, parseFen, START_PLACEMENT, type EditorPosition } from '../../lib/boardEdit'
import { openPosition } from '../../lib/openPosition'
import { TopBar } from '../TopBar'
import { BoardEditor } from './BoardEditor'
import { BoardImageDrop } from './BoardImageDrop'

const START: EditorPosition = {
  placement: START_PLACEMENT,
  turn: 'w',
  castling: { K: true, Q: true, k: true, q: true },
}

const PRIMARY =
  'flex-1 rounded-full bg-primary font-semibold px-4 py-2.5 text-sm text-on-primary shadow-lift hover:bg-primary-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink disabled:cursor-not-allowed disabled:opacity-40'
const SECONDARY =
  'flex-1 rounded-full border border-line-strong bg-surface px-4 py-2.5 text-sm font-semibold text-ink hover:bg-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink disabled:cursor-not-allowed disabled:opacity-40'

export function BoardScreen() {
  const [position, setPosition] = useState<EditorPosition>(() => {
    const fen = new URLSearchParams(window.location.search).get('fen')
    return (fen && parseFen(fen)) || START
  })
  const [unsure, setUnsure] = useState<string[]>([])
  // The last board read from an image, to go back to after editing it.
  const [read, setRead] = useState<{ position: EditorPosition; unsure: string[] } | null>(null)

  // Keep ?fen= in the URL so the position can be bookmarked or shared.
  useEffect(() => {
    const url = new URL(window.location.href)
    url.searchParams.set('fen', buildFen(position))
    window.history.replaceState(null, '', url)
  }, [position])

  return (
    <div className="min-h-dvh bg-canvas text-ink">
      <TopBar />
      <main className="mx-auto max-w-6xl px-4 pt-6 sm:px-5 lg:pt-8 lg:pb-10">
        <header className="mb-5">
          <h1 className="font-book text-3xl font-semibold tracking-tight">Set up a position</h1>
          <p className="mt-1 max-w-prose text-ink-soft">
            Place the pieces by hand, paste a FEN, or start from a photo or screenshot of a board.
          </p>
        </header>
        <BoardEditor
          value={position}
          onChange={setPosition}
          unsure={unsure}
          onReset={() => setUnsure([])}
          readPosition={read?.position}
          onBackToRead={() => setUnsure(read?.unsure ?? [])}
          extra={
            <BoardImageDrop
              onRead={(r) => {
                const parsed = parseFen(r.fen)
                if (parsed) {
                  setPosition(parsed)
                  setRead({ position: parsed, unsure: r.lowConfidence })
                }
                setUnsure(r.lowConfidence)
              }}
            />
          }
          actions={(fen) => (
            <>
              <button className={PRIMARY} onClick={() => openPosition(fen, 'explore')}>
                Analyse in Explore
              </button>
              <button className={SECONDARY} onClick={() => openPosition(fen, 'play')}>
                Play vs computer
              </button>
            </>
          )}
        />
      </main>
    </div>
  )
}
