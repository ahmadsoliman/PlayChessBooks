// SPDX-License-Identifier: GPL-3.0-or-later
// The board editor (PRD §22): used on /board and as the position review in the import flow.
import type { Piece, Role } from '@lichess-org/chessground/types'
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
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
import { copyText } from '../../lib/clipboard'
import { EditorBoard, type StartDrag, type Tool } from './EditorBoard'
import './editor.css'

const ROLES: Role[] = ['king', 'queen', 'rook', 'bishop', 'knight', 'pawn']
const CASTLES: [Color, [keyof Castling, string][]][] = [
  [
    'white',
    [
      ['K', 'O-O'],
      ['Q', 'O-O-O'],
    ],
  ],
  [
    'black',
    [
      ['k', 'O-O'],
      ['q', 'O-O-O'],
    ],
  ],
]

/** A quiet button for board-wide actions (flip, reset, clear). */
const QUIET =
  'inline-flex items-center gap-1.5 rounded-md px-2.5 py-2 text-sm text-ink-soft hover:bg-hover hover:text-ink focus-visible:outline-2 focus-visible:outline-ink'
/** One option of a two-way switch. */
const segment = (active: boolean) =>
  `inline-flex items-center gap-1.5 rounded-[5px] px-3 py-1.5 text-sm transition-colors focus-visible:outline-2 focus-visible:outline-ink ${
    active ? 'bg-primary text-on-primary shadow-sm' : 'text-ink-soft hover:text-ink'
  }`
const SWITCH = 'inline-flex rounded-md border border-rule bg-surface p-0.5'
const LABEL = 'font-book text-[0.95rem] font-semibold text-ink'

const cap = (c: Color) => (c === 'white' ? 'White' : 'Black')

export interface BoardEditorProps {
  value: EditorPosition
  onChange: (p: EditorPosition) => void
  /** Squares the board reader was unsure about; ringed in yellow. */
  unsure?: string[]
  /** Buttons that use the position, e.g. Explore / Play; disabled while it is not legal. */
  actions: (fen: string) => ReactNode
  /** Shown first in the side panel, e.g. the board photo drop zone. */
  extra?: ReactNode
  /** Shown under the FEN field, e.g. the PGN field. */
  belowFen?: ReactNode
  /** Called when the board is cleared or reset to the starting position. */
  onReset?: () => void
  /** The position read from an image: "Back to the board as read" puts it back. */
  readPosition?: EditorPosition | null
  /** Called when the read position is put back (to ring the unsure squares again). */
  onBackToRead?: () => void
}

export function BoardEditor({
  value,
  onChange,
  unsure = [],
  actions,
  extra,
  belowFen,
  onReset,
  readPosition,
  onBackToRead,
}: BoardEditorProps) {
  const [tool, setTool] = useState<Tool>({ kind: 'move' })
  const [orientation, setOrientation] = useState<Color>('white')
  const [fenText, setFenText] = useState<string | null>(null) // null: show the current FEN
  const [copied, setCopied] = useState(false)
  const startDrag = useRef<StartDrag | null>(null)
  // On touch, chessground ends a drag by cancelling the tap's click, so a tap that did not
  // move is picked up here instead, and the click that may still follow is ignored.
  const touchTapUntil = useRef(0)
  const fen = buildFen(value)
  const issues = useMemo(() => problems(value), [value])
  const allowed = castlingAllowed(value.placement)
  const badFen = fenText !== null && !parseFen(fenText)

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

  const tray = (color: Color) => (
    <div
      className="piece-tray flex justify-between gap-1 sm:justify-start"
      role="group"
      aria-label={`${color} pieces`}
    >
      {ROLES.map((role) => {
        const active =
          tool.kind === 'place' && tool.piece.role === role && tool.piece.color === color
        return (
          <button
            key={role}
            aria-label={`${color} ${role}`}
            aria-pressed={active}
            title={`Place a ${color} ${role}`}
            className="tray-piece h-11 w-11 cursor-grab touch-none rounded-md p-1 lg:h-10 lg:w-10 ring-1 ring-transparent hover:bg-hover hover:ring-rule focus-visible:outline-2 focus-visible:outline-ink aria-pressed:ring-ink"
            onClick={() => {
              if (Date.now() > touchTapUntil.current) pick({ role, color })
            }}
            // Drag the piece straight onto a square (PRD §25.4).
            onMouseDown={(e) => {
              if (e.button !== 0) return
              e.preventDefault()
              startDrag.current?.({ role, color }, e.nativeEvent)
            }}
            onTouchStart={(e) => {
              const t0 = e.touches[0]
              startDrag.current?.({ role, color }, e.nativeEvent)
              document.addEventListener(
                'touchend',
                (end) => {
                  const t1 = end.changedTouches[0]
                  if (
                    t0 &&
                    t1 &&
                    Math.hypot(t1.clientX - t0.clientX, t1.clientY - t0.clientY) < 10
                  ) {
                    touchTapUntil.current = Date.now() + 700
                    pick({ role, color })
                  }
                },
                { once: true },
              )
            }}
          >
            <TrayPiece color={color} role={role} />
          </button>
        )
      })}
    </div>
  )

  const hint =
    tool.kind === 'place'
      ? `Tap squares to place the ${tool.piece.color} ${tool.piece.role}; it replaces what is there. Tap it in the tray again to stop.`
      : tool.kind === 'erase'
        ? 'Tap pieces to remove them.'
        : 'Drag pieces to move them, or off the board to remove them. Drag a piece from a tray onto a square, or tap it and then tap squares.'

  return (
    <div
      className="grid gap-6 lg:grid-cols-[auto_minmax(0,1fr)] lg:grid-rows-[auto_auto_1fr] lg:gap-x-10"
      data-testid="board-editor"
    >
      {extra && <div className="lg:col-start-2 lg:row-start-1 lg:max-w-md">{extra}</div>}
      <div className="mx-auto flex w-full max-w-[min(100%,58dvh)] flex-col gap-2 lg:col-start-1 lg:row-span-3 lg:row-start-1 lg:mx-0 lg:w-[max(22rem,min(calc(100dvh-21.5rem),52vw))] lg:max-w-none">
        {tray(orientation === 'white' ? 'black' : 'white')}
        <div className="rounded-md shadow-lift">
          <EditorBoard
            placement={value.placement}
            orientation={orientation}
            tool={tool}
            unsure={unsure}
            onChange={setPlacement}
            dragRef={startDrag}
          />
        </div>
        <div className="flex flex-wrap items-center gap-x-2 gap-y-2">
          <div className="w-full lg:w-auto">{tray(orientation)}</div>
          <div className={`${SWITCH} lg:ml-auto`} role="group" aria-label="Tool">
            <button
              className={segment(tool.kind !== 'erase')}
              aria-pressed={tool.kind === 'move'}
              onClick={() => setTool({ kind: 'move' })}
            >
              <span aria-hidden="true">✋</span> Move
            </button>
            <button
              className={segment(tool.kind === 'erase')}
              aria-pressed={tool.kind === 'erase'}
              onClick={() => setTool({ kind: 'erase' })}
            >
              <span aria-hidden="true">⌫</span> Erase
            </button>
          </div>
          <div className="-mx-2.5 flex w-[calc(100%+1.25rem)] items-center justify-between sm:justify-start">
            <button
              className={QUIET}
              onClick={() => setOrientation((o) => (o === 'white' ? 'black' : 'white'))}
            >
              <span aria-hidden="true">⇅</span> Flip board
            </button>
            <button
              className={QUIET}
              onClick={() => {
                onChange({
                  placement: START_PLACEMENT,
                  turn: 'w',
                  castling: { K: true, Q: true, k: true, q: true },
                })
                onReset?.()
              }}
            >
              <span aria-hidden="true">↺</span> Start position
            </button>
            <button
              className={QUIET}
              onClick={() => {
                setPlacement(EMPTY_PLACEMENT)
                onReset?.()
              }}
            >
              <span aria-hidden="true">∅</span> Clear board
            </button>
          </div>
          {readPosition && (
            <button
              className={`${QUIET} -mx-2.5`}
              disabled={buildFen(readPosition) === fen}
              onClick={() => {
                onChange(readPosition)
                onBackToRead?.()
              }}
              title="Undo your changes: the position as it was read from the image"
            >
              <span aria-hidden="true">⟲</span> Back to the board as read
            </button>
          )}
        </div>
        <p className="text-sm leading-snug text-ink-soft" aria-live="polite">
          {hint}
        </p>
      </div>

      <div className="flex min-w-0 flex-col gap-5 text-sm text-ink lg:col-start-2 lg:row-start-2 lg:max-w-md">
        {unsure.length > 0 && (
          <p
            className="rounded-md border-l-4 border-marker bg-surface px-3 py-2 text-ink"
            data-testid="unsure-note"
          >
            {unsure.length === 1 ? '1 square was' : `${unsure.length} squares were`} hard to read.
            Check {unsure.join(', ')}, ringed in yellow on the board.
          </p>
        )}

        <div className="flex flex-col gap-4 lg:border-t lg:border-rule lg:pt-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className={LABEL}>To move</span>
            <div className={SWITCH} role="radiogroup" aria-label="Who is to move">
              {(['w', 'b'] as const).map((side) => (
                <label
                  key={side}
                  className={`${segment(value.turn === side)} relative cursor-pointer has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-ink`}
                >
                  <input
                    type="radio"
                    name="turn"
                    className="absolute inset-0 cursor-pointer appearance-none rounded-[5px] opacity-0"
                    checked={value.turn === side}
                    onChange={() => onChange({ ...value, turn: side })}
                  />
                  <span
                    aria-hidden="true"
                    className={`h-3 w-3 rounded-full ring-1 ${side === 'w' ? 'bg-white ring-ink/40' : 'bg-[#1b2236] ring-ink/40'}`}
                  />
                  {side === 'w' ? 'White' : 'Black'}
                </label>
              ))}
            </div>
          </div>

          <fieldset className="flex flex-col gap-2">
            <legend className={`${LABEL} mb-2`}>Castling rights</legend>
            {CASTLES.map(([color, sides]) => (
              <div key={color} className="flex items-center gap-2">
                <span className="w-12 text-ink-soft">{cap(color)}</span>
                {sides.map(([key, label]) => (
                  <label
                    key={key}
                    title={
                      allowed[key] ? undefined : 'The king or rook is not on its starting square'
                    }
                    className={`relative inline-flex min-w-20 items-center gap-2 rounded-md border px-2.5 py-1.5 font-mono text-xs ${
                      allowed[key]
                        ? 'cursor-pointer border-rule bg-surface hover:border-ink-soft has-[:checked]:border-ink has-[:checked]:bg-ink/5'
                        : 'cursor-not-allowed border-dashed border-rule text-ink-soft/60'
                    } has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-ink`}
                  >
                    <input
                      type="checkbox"
                      aria-label={`${cap(color)} ${label}`}
                      className="peer absolute inset-0 cursor-[inherit] appearance-none rounded-md opacity-0"
                      disabled={!allowed[key]}
                      checked={value.castling[key] && allowed[key]}
                      onChange={(e) =>
                        onChange({
                          ...value,
                          castling: { ...value.castling, [key]: e.target.checked },
                        })
                      }
                    />
                    <span
                      aria-hidden="true"
                      className="flex h-3.5 w-3.5 items-center justify-center rounded-[3px] border border-current text-[10px] leading-none text-transparent peer-checked:border-primary peer-checked:bg-primary peer-checked:text-on-primary"
                    >
                      ✓
                    </span>
                    {label}
                  </label>
                ))}
              </div>
            ))}
          </fieldset>

          <div className="flex flex-col gap-1.5">
            <label htmlFor="editor-fen" className={LABEL}>
              FEN
            </label>
            <div className="flex gap-1.5">
              <input
                id="editor-fen"
                aria-label="FEN"
                aria-invalid={badFen}
                aria-describedby={badFen ? 'editor-fen-error' : undefined}
                spellCheck={false}
                value={fenText ?? fen}
                onFocus={(e) => e.target.select()}
                onChange={(e) => {
                  setFenText(e.target.value)
                  const parsed = parseFen(e.target.value)
                  if (parsed) onChange(parsed)
                }}
                onBlur={() => setFenText(null)}
                className={`min-w-0 flex-1 rounded-md border bg-surface px-2.5 py-2 font-mono text-xs focus:outline-2 focus:outline-ink ${
                  badFen ? 'border-red-500' : 'border-rule'
                }`}
              />
              <button
                className="shrink-0 rounded-md border border-rule bg-surface px-3 text-sm text-ink-soft hover:border-ink-soft hover:text-ink focus-visible:outline-2 focus-visible:outline-ink"
                onClick={async () => {
                  setCopied(await copyText(fen))
                  setTimeout(() => setCopied(false), 1500)
                }}
              >
                {copied ? 'Copied' : 'Copy'}
              </button>
            </div>
            {badFen ? (
              <span id="editor-fen-error" className="text-red-700">
                This is not a valid FEN yet.
              </span>
            ) : (
              <span className="text-xs text-ink-soft">Paste a FEN here to load it.</span>
            )}
          </div>
          {belowFen}
        </div>
      </div>
      <div className="sticky bottom-0 z-10 -mx-4 flex flex-col gap-3 border-t border-rule bg-page/95 px-4 pt-4 pb-[max(1rem,env(safe-area-inset-bottom))] backdrop-blur lg:static lg:col-start-2 lg:row-start-3 lg:mx-0 lg:max-w-md lg:self-start lg:bg-transparent lg:px-0 lg:pb-0 lg:backdrop-blur-none">
        {issues.length > 0 && (
          <div role="alert" className="rounded-md border-l-4 border-red-500 bg-surface px-3 py-2">
            <p className="font-semibold text-red-800">Not a legal position yet</p>
            <ul className="mt-1 list-disc pl-5 text-ink">
              {issues.map((i) => (
                <li key={i}>{i}</li>
              ))}
            </ul>
          </div>
        )}
        <fieldset
          disabled={issues.length > 0}
          className="editor-actions flex flex-wrap gap-2"
          data-testid="editor-actions"
        >
          {actions(fen)}
        </fieldset>
      </div>
    </div>
  )
}

/**
 * A chessground piece drawn outside the board. The cburnett theme styles `piece` elements,
 * which React warns about as an unknown tag, so the element is made with the DOM API.
 */
function TrayPiece({ color, role }: { color: Color; role: Role }) {
  const wrap = useRef<HTMLSpanElement>(null)
  useEffect(() => {
    const el = wrap.current
    if (!el) return
    const piece = document.createElement('piece')
    piece.className = `${color} ${role}`
    el.replaceChildren(piece)
    return () => piece.remove()
  }, [color, role])
  return <span ref={wrap} className="cg-wrap" aria-hidden="true" />
}
