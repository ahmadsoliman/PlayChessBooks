// SPDX-License-Identifier: GPL-3.0-or-later
// Shows a coach answer: plain sentences, with every move as a chip that previews the board
// on hover (MovePreview) and, when `onLine` is given, shows the line on the board on click.
import type { CoachLineMove, CoachReply as Reply, CoachSegment } from '../../lib/coach'
import { previewProps } from '../../lib/movePreview'

const SOURCE: Record<string, { label: string; title: string }> = {
  engine: { label: 'engine', title: 'This line is Stockfish’s' },
  book: { label: 'book', title: 'This line is in the book' },
  game: { label: 'game', title: 'This line was played in your game' },
}

export function CoachLine({
  seg,
  onLine,
}: {
  seg: Extract<CoachSegment, { kind: 'line' }>
  onLine?: (from: string, moves: CoachLineMove[], upTo: number) => void
}) {
  const src = seg.source ? SOURCE[seg.source] : null
  return (
    <span className="whitespace-normal" data-testid="coach-line">
      {seg.moves.map((m, i) => (
        <button
          key={i}
          type="button"
          {...previewProps(m.fenAfter, m.uci)}
          onClick={onLine ? () => onLine(seg.from, seg.moves, i) : undefined}
          className={`mx-px rounded px-1 py-0.5 font-semibold whitespace-nowrap ${
            onLine ? 'hover:bg-hover' : 'cursor-default'
          }`}
        >
          {m.san}
        </button>
      ))}
      {src && (
        <span
          title={src.title}
          className="ml-0.5 rounded-full border border-line px-1.5 align-middle text-[0.65rem] font-medium tracking-wide text-ink-faint uppercase"
        >
          {src.label}
        </span>
      )}
    </span>
  )
}

/** One coach answer, paragraph by paragraph. */
export function CoachReply({
  reply,
  onLine,
  compact,
}: {
  reply: Pick<Reply, 'paragraphs'>
  onLine?: (from: string, moves: CoachLineMove[], upTo: number) => void
  /** One tight paragraph block, for the bars under the board. */
  compact?: boolean
}) {
  return (
    <div className={compact ? 'space-y-1' : 'space-y-2'} data-testid="coach-reply">
      {reply.paragraphs.map((p, i) => (
        <p key={i} className="leading-relaxed">
          {p.map((seg, j) =>
            seg.kind === 'text' ? (
              <span key={j}>{seg.text}</span>
            ) : (
              <CoachLine key={j} seg={seg} onLine={onLine} />
            ),
          )}
        </p>
      ))}
    </div>
  )
}

/** "Thinking…" while an answer is on its way. */
export function CoachThinking() {
  return (
    <p
      className="flex items-center gap-2 text-sm text-ink-soft"
      role="status"
      data-testid="coach-thinking"
    >
      <span
        aria-hidden="true"
        className="inline-block h-2 w-2 animate-pulse rounded-full bg-primary"
      />
      The coach is thinking…
    </p>
  )
}
