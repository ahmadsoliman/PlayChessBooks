// SPDX-License-Identifier: GPL-3.0-or-later
// /board: set up a position, then open it in Explore or Play vs computer (PRD §5.4).
import { useEffect, useState } from 'react'
import { buildFen, parseFen, START_PLACEMENT, type EditorPosition } from '../../lib/boardEdit'
import { openPosition } from '../../lib/openPosition'
import { TopBar } from '../TopBar'
import { BoardEditor } from './BoardEditor'
import { BoardPhotoButton } from './BoardPhotoButton'

const START: EditorPosition = {
  placement: START_PLACEMENT,
  turn: 'w',
  castling: { K: true, Q: true, k: true, q: true },
}

const ACTION =
  'rounded-md bg-stone-800 px-4 py-2 text-sm font-semibold text-white hover:bg-stone-700'

export function BoardScreen() {
  const [position, setPosition] = useState<EditorPosition>(() => {
    const fen = new URLSearchParams(window.location.search).get('fen')
    return (fen && parseFen(fen)) || START
  })
  const [unsure, setUnsure] = useState<string[]>([])

  // Keep ?fen= in the URL so the position can be bookmarked or shared.
  useEffect(() => {
    const url = new URL(window.location.href)
    url.searchParams.set('fen', buildFen(position))
    window.history.replaceState(null, '', url)
  }, [position])

  return (
    <div className="min-h-dvh bg-stone-100 text-stone-900">
      <TopBar />
      <main className="mx-auto max-w-6xl p-4">
        <h1 className="mb-3 text-xl font-bold">Set up a position</h1>
        <BoardEditor
          value={position}
          onChange={setPosition}
          unsure={unsure}
          extra={
            <BoardPhotoButton
              onRead={(r) => {
                const parsed = parseFen(r.fen)
                if (parsed) setPosition(parsed)
                setUnsure(r.lowConfidence)
              }}
            />
          }
          actions={(fen) => (
            <>
              <button className={ACTION} onClick={() => openPosition(fen, 'explore')}>
                Analyse in Explore
              </button>
              <button className={ACTION} onClick={() => openPosition(fen, 'play')}>
                Play vs computer
              </button>
            </>
          )}
        />
      </main>
    </div>
  )
}
