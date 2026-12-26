// SPDX-License-Identifier: GPL-3.0-or-later
// Load a PGN in the board editor (PRD §22.5): paste it, choose a .pgn file, or drop one. The
// board goes to the last position, and Explore opens with the moves.
import { useState } from 'react'
import { useFileDrop, type Accept } from '../../hooks/useFileDrop'
import { endLabel, readPgn, type LoadedPgn } from '../../lib/pgnRead'

const isPgnFile: Accept = (f) => /\.(pgn|txt)$/i.test(f.name) || f.type.startsWith('text/')
/** Far more than one game needs; a database file would freeze the text field. */
const MAX_BYTES = 1_000_000

interface Props {
  text: string
  onText: (text: string) => void
  /** The game loaded from the text. */
  pgn: LoadedPgn | null
  /** The board still shows the game's last position, so its moves come along. */
  inUse: boolean
  onLoad: (pgn: LoadedPgn | null) => void
}

export function PgnField({ text, onText, pgn, inUse, onLoad }: Props) {
  const [error, setError] = useState<string | null>(null)

  const read = (value: string) => {
    onText(value)
    const result = value.trim() ? readPgn(value) : null
    setError(result && !result.ok ? result.error : null)
    onLoad(result?.ok ? result.pgn : null)
  }
  const { over, dropProps, onInputChange } = useFileDrop(
    (file) => {
      if (file.size > MAX_BYTES)
        return setError('This file is too big. Paste the one game you want to load.')
      file.text().then(read, () => setError('This file could not be read.'))
    },
    { accept: isPgnFile, onReject: () => setError('That is not a PGN file.') },
  )

  return (
    <div className="flex flex-col gap-1.5" {...dropProps}>
      <div className="flex items-center justify-between gap-2">
        <label htmlFor="editor-pgn" className="font-book text-[0.95rem] font-semibold text-ink">
          PGN
        </label>
        <label className="cursor-pointer rounded-md px-2 py-1 text-sm text-ink-soft hover:bg-hover hover:text-ink has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-ink">
          Choose a file
          <input
            type="file"
            accept=".pgn,.txt,application/x-chess-pgn,text/plain"
            aria-label="PGN file"
            className="sr-only"
            onChange={onInputChange}
          />
        </label>
      </div>
      <textarea
        id="editor-pgn"
        rows={3}
        spellCheck={false}
        value={text}
        placeholder="1. e4 e5 2. Nf3 Nc6 3. Bb5"
        aria-invalid={!!error}
        aria-describedby="editor-pgn-status"
        onChange={(e) => read(e.target.value)}
        className={`min-h-20 w-full resize-y rounded-md border bg-surface px-2.5 py-2 font-mono text-xs placeholder:text-ink-faint focus:outline-2 focus:outline-ink ${
          error ? 'border-red-500' : over ? 'border-ink' : 'border-rule'
        }`}
      />
      <div id="editor-pgn-status" aria-live="polite" data-testid="pgn-status">
        {error ? (
          <span className="text-red-700">{error}</span>
        ) : pgn && inUse ? (
          <PgnLoaded pgn={pgn} />
        ) : pgn ? (
          <span>
            The board no longer shows the end of this PGN, so its moves are left out.{' '}
            <button
              type="button"
              onClick={() => onLoad(pgn)}
              className="font-medium text-ink underline decoration-line-strong underline-offset-2 hover:decoration-ink"
            >
              Load the PGN again
            </button>
          </span>
        ) : (
          <span className="text-xs text-ink-soft">
            Paste a game to load its last position and keep its moves for the analysis.
          </span>
        )}
      </div>
    </div>
  )
}

function PgnLoaded({ pgn }: { pgn: LoadedPgn }) {
  const { stoppedAt, cutVariations, games } = pgn
  return (
    <>
      <span className="font-medium">
        Moves loaded up to {endLabel(pgn)}, the position on the board.
      </span>
      {stoppedAt && (
        <span className="block text-red-700">
          Stopped at {stoppedAt}, which can't be played. The moves before it are loaded.
        </span>
      )}
      {cutVariations > 0 && (
        <span className="block text-ink-soft">
          {cutVariations === 1 ? 'One variation was' : `${cutVariations} variations were`} cut short
          at a move that can't be played.
        </span>
      )}
      {games > 1 && (
        <span className="block text-ink-soft">
          This PGN has {games} games. The first one is loaded.
        </span>
      )}
    </>
  )
}
