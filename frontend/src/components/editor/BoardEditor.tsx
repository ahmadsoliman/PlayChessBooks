// SPDX-License-Identifier: GPL-3.0-or-later
// The board editor (PRD §22): used on /board and as the position review in the import flow.
import type { Piece, Role } from '@lichess-org/chessground/types'
import { useMemo, useState, type ReactNode } from 'react'
import {
  buildFen,
  castlingAllowed,
  EMPTY_PLACEMENT,
  fixCastling,
  parseFen,
  problems,
  START_PLACEMENT,
  type Castling,
  type EditorPosition,
} from '../../lib/boardEdit'
import type { Color } from '../../lib/position'
import { EditorBoard, type Tool } from './EditorBoard'

const ROLES: [Role, string][] = [
  ['king', 'king'],
  ['queen', 'queen'],
  ['rook', 'rook'],
  ['bishop', 'bishop'],
  ['knight', 'knight'],
  ['pawn', 'pawn'],
]
const GLYPHS: Record<Color, Record<Role, string>> = {
  white: { king: '♔', queen: '♕', rook: '♖', bishop: '♗', knight: '♘', pawn: '♙' },
  black: { king: '♚', queen: '♛', rook: '♜', bishop: '♝', knight: '♞', pawn: '♟' },
}
const CASTLING_LABELS: [keyof Castling, string][] = [
  ['K', 'White O-O'],
  ['Q', 'White O-O-O'],
  ['k', 'Black O-O'],
  ['q', 'Black O-O-O'],
]

const BUTTON = 'rounded-md border border-stone-300 bg-white px-3 py-1.5 text-sm hover:bg-stone-100'

export interface BoardEditorProps {
  value: EditorPosition
  onChange: (p: EditorPosition) => void
  /** Squares the board reader was unsure about; ringed in yellow. */
  unsure?: string[]
  /** Buttons that use the position, e.g. Explore / Play; rendered only when it is legal. */
  actions: (fen: string) => ReactNode
  /** Extra controls, e.g. "Read a board photo". */
  extra?: ReactNode
}

export function BoardEditor({ value, onChange, unsure = [], actions, extra }: BoardEditorProps) {
  const [tool, setTool] = useState<Tool>({ kind: 'move' })
  const [orientation, setOrientation] = useState<Color>('white')
  const [fenText, setFenText] = useState<string | null>(null) // null: show the current FEN
  const fen = buildFen(value)
  const issues = useMemo(() => problems(value), [value])
  const allowed = castlingAllowed(value.placement)

  // Castling rights the new placement no longer allows are dropped, so they don't
  // silently come back when a king or rook returns to its square.
  const setPlacement = (placement: string) =>
    onChange({ ...value, placement, castling: fixCastling(placement, value.castling) })

  const pick = (piece: Piece) =>
    setTool((t) =>
      t.kind === 'place' && t.piece.role === piece.role && t.piece.color === piece.color
        ? { kind: 'move' }
        : { kind: 'place', piece },
    )

  const toolButton = (active: boolean) =>
    `flex h-11 w-11 items-center justify-center rounded-md border text-3xl leading-none ${
      active ? 'border-blue-600 bg-blue-100' : 'border-stone-300 bg-white hover:bg-stone-100'
    }`

  const palette = (color: Color) => (
    <div className="flex flex-wrap gap-1" role="group" aria-label={`${color} pieces`}>
      {ROLES.map(([role, name]) => {
        const active =
          tool.kind === 'place' && tool.piece.role === role && tool.piece.color === color
        return (
          <button
            key={role}
            aria-label={`${color} ${name}`}
            aria-pressed={active}
            className={toolButton(active)}
            onClick={() => pick({ role, color })}
          >
            {GLYPHS[color][role]}
          </button>
        )
      })}
    </div>
  )

  return (
    <div className="flex flex-col gap-4 lg:flex-row" data-testid="board-editor">
      <div className="mx-auto w-full max-w-[min(100vw,60dvh)] lg:mx-0 lg:w-[min(calc(100dvh-10rem),52vw)] lg:max-w-none">
        <div className="mb-2">{palette(orientation === 'white' ? 'black' : 'white')}</div>
        <EditorBoard
          placement={value.placement}
          orientation={orientation}
          tool={tool}
          unsure={unsure}
          onChange={setPlacement}
        />
        <div className="mt-2">{palette(orientation)}</div>
      </div>

      <div className="flex min-w-0 flex-1 flex-col gap-3 text-sm">
        <div className="flex flex-wrap gap-2">
          <button
            className={`${BUTTON} ${tool.kind === 'move' ? 'border-blue-600 bg-blue-100' : ''}`}
            aria-pressed={tool.kind === 'move'}
            onClick={() => setTool({ kind: 'move' })}
          >
            ✋ Move pieces
          </button>
          <button
            className={`${BUTTON} ${tool.kind === 'erase' ? 'border-blue-600 bg-blue-100' : ''}`}
            aria-pressed={tool.kind === 'erase'}
            onClick={() => setTool({ kind: 'erase' })}
          >
            ⌫ Eraser
          </button>
          <button className={BUTTON} onClick={() => setPlacement(EMPTY_PLACEMENT)}>
            Clear board
          </button>
          <button
            className={BUTTON}
            onClick={() =>
              onChange({
                placement: START_PLACEMENT,
                turn: 'w',
                castling: { K: true, Q: true, k: true, q: true },
              })
            }
          >
            Starting position
          </button>
          <button
            className={BUTTON}
            onClick={() => setOrientation((o) => (o === 'white' ? 'black' : 'white'))}
          >
            Flip board
          </button>
        </div>
        <p className="text-stone-500">
          {tool.kind === 'place'
            ? 'Tap squares to place the piece. Tap the piece again to stop.'
            : tool.kind === 'erase'
              ? 'Tap pieces to remove them.'
              : 'Drag pieces to move them; drag a piece off the board to remove it.'}
        </p>

        <fieldset className="flex flex-wrap items-center gap-3">
          <legend className="mb-1 font-semibold">Who is to move</legend>
          {(['w', 'b'] as const).map((side) => (
            <label key={side} className="flex items-center gap-1.5">
              <input
                type="radio"
                name="turn"
                checked={value.turn === side}
                onChange={() => onChange({ ...value, turn: side })}
              />
              {side === 'w' ? 'White' : 'Black'}
            </label>
          ))}
        </fieldset>

        <fieldset className="flex flex-wrap items-center gap-3">
          <legend className="mb-1 font-semibold">Castling</legend>
          {CASTLING_LABELS.map(([key, label]) => (
            <label
              key={key}
              className={`flex items-center gap-1.5 ${allowed[key] ? '' : 'text-stone-400'}`}
              title={allowed[key] ? undefined : 'The king or rook is not on its starting square'}
            >
              <input
                type="checkbox"
                disabled={!allowed[key]}
                checked={value.castling[key] && allowed[key]}
                onChange={(e) =>
                  onChange({ ...value, castling: { ...value.castling, [key]: e.target.checked } })
                }
              />
              {label}
            </label>
          ))}
        </fieldset>

        <label className="flex flex-col gap-1">
          <span className="font-semibold">FEN</span>
          <input
            aria-label="FEN"
            spellCheck={false}
            value={fenText ?? fen}
            onChange={(e) => {
              setFenText(e.target.value)
              const parsed = parseFen(e.target.value)
              if (parsed) onChange(parsed)
            }}
            onBlur={() => setFenText(null)}
            className={`rounded-md border px-2 py-1.5 font-mono text-xs ${
              fenText !== null && !parseFen(fenText) ? 'border-red-400' : 'border-stone-300'
            }`}
          />
          {fenText !== null && !parseFen(fenText) && (
            <span className="text-red-700">This is not a valid FEN yet.</span>
          )}
        </label>

        {extra}

        {unsure.length > 0 && (
          <p className="rounded-md bg-amber-50 px-3 py-2 text-amber-900" data-testid="unsure-note">
            {unsure.length === 1 ? '1 square was' : `${unsure.length} squares were`} hard to read:
            check {unsure.join(', ')} (ringed in yellow).
          </p>
        )}

        {issues.length > 0 ? (
          <div
            role="alert"
            className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-red-900"
          >
            <p className="font-semibold">This position is not legal yet:</p>
            <ul className="mt-1 list-disc pl-5">
              {issues.map((i) => (
                <li key={i}>{i}</li>
              ))}
            </ul>
          </div>
        ) : (
          <div className="flex flex-wrap gap-2" data-testid="editor-actions">
            {actions(fen)}
          </div>
        )}
      </div>
    </div>
  )
}
