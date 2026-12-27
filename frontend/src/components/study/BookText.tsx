// SPDX-License-Identifier: GPL-3.0-or-later
import { previewProps } from '../../lib/movePreview'
// Renders the author's text and moves in book order (PRD §10.1).
import { Fragment, useEffect, useMemo, useRef } from 'react'
import { playSan } from '../../lib/position'
import { DEPTH_BORDER, DEPTH_TEXT, lastMoveLabel, moveLabel } from '../../lib/display'
import { evalNags, moveNag } from '../../lib/nag'
import { isUserNode } from '../../lib/exploreTree'
import { noteNodeIds } from '../../lib/readingNotes'
import { sideLineShown } from '../../lib/sideLines'
import { node as getNode, parentOf, variationStarts } from '../../lib/tree'
import { useLesson } from '../../store/lessonStore'
import type { MoveNode, TextBlock } from '../../types/lesson'

export function MoveChip({
  n,
  forceNumber,
  bold,
}: {
  n: MoveNode
  forceNumber: boolean
  bold?: boolean
}) {
  const tree = useLesson((s) => s.tree)!
  const current = useLesson((s) => s.currentId === n.id && !s.temp)
  const goTo = useLesson((s) => s.goTo)
  const ref = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    if (current) ref.current?.scrollIntoView?.({ block: 'center', behavior: 'smooth' })
  }, [current])
  const nag = moveNag(n.nags)
  const evals = evalNags(n.nags)
  return (
    <button
      ref={ref}
      data-node-id={n.id}
      {...previewProps(n.fenAfter, n.uci)}
      data-yours={isUserNode(n) || undefined}
      aria-current={current ? 'step' : undefined}
      onClick={() => goTo(n.id)}
      className={`mx-0.5 rounded px-1 py-0.5 whitespace-nowrap transition-colors hover:bg-hover ${
        bold ? 'font-bold' : ''
      } ${isUserNode(n) && !current ? 'text-violet-700' : ''} ${current ? 'bg-marker text-on-marker shadow-[0_0_0_2px_var(--marker)] hover:bg-marker' : ''}`}
    >
      {moveLabel(tree, n, forceNumber)}
      {nag && (
        <span className={`ml-0.5 font-bold ${current ? '' : nag.text}`} title={nag.label}>
          {nag.glyph}
        </span>
      )}
      {evals.map((e) => (
        <span
          key={e.glyph}
          className={`ml-1 text-xs text-ink-soft ${current ? 'dark:text-on-marker' : ''}`}
          title={e.label}
        >
          {e.glyph}
        </span>
      ))}
    </button>
  )
}

export function CommentBlocks({ blocks, inline }: { blocks: TextBlock[]; inline?: boolean }) {
  if (!blocks.length) return null
  if (inline) {
    return (
      <span className="text-ink-soft">
        {' '}
        {blocks.map((b, i) => (
          <Segments key={i} block={b} />
        ))}{' '}
      </span>
    )
  }
  return (
    <>
      {blocks.map((b, i) => (
        <p key={i} className="my-2 leading-relaxed text-ink">
          <Segments block={b} />
        </p>
      ))}
    </>
  )
}

function Segments({ block }: { block: TextBlock }) {
  const tree = useLesson((s) => s.tree)!
  const goTo = useLesson((s) => s.goTo)
  const setRef = useLesson((s) => s.setRefHighlight)
  const playMove = useLesson((s) => s.playMove)
  return (
    <>
      {block.segments.map((seg, i) => {
        if (seg.kind === 'text') return <Fragment key={i}>{seg.text}</Fragment>
        if (seg.kind === 'squareRef') {
          return (
            <button
              key={i}
              className="font-semibold text-link underline decoration-dotted underline-offset-2"
              onClick={() => setRef({ kind: 'square', square: seg.square })}
            >
              {seg.text}
            </button>
          )
        }
        // A move only playable later in a plan ("Ng5 and then Nxf7") stays plain text.
        if (!seg.legal) return <Fragment key={i}>{seg.text}</Fragment>
        const fromNode = tree.byId.get(seg.fromNodeId)
        const after = fromNode ? refPlayed(fromNode.fenAfter, seg.san, seg.side) : null
        return (
          <button
            key={i}
            {...previewProps(after?.fen, after?.uci)}
            className="font-semibold text-link underline decoration-dotted underline-offset-2"
            title={`Show ${seg.san} on the board; tap again to play it`}
            onClick={() => {
              const s = useLesson.getState()
              const from = getNode(tree, seg.fromNodeId)
              const moved = refMove(from.fenAfter, seg.san, seg.side)
              const h = s.refHighlight
              const shown =
                moved &&
                h?.kind === 'arrow' &&
                h.from + h.to === moved.slice(0, 4) &&
                s.currentId === seg.fromNodeId &&
                !s.temp
              // Second tap: play it on a temporary branch, if it is that side's turn.
              if (shown && from.fenAfter.split(' ')[1] === seg.side) {
                playMove(moved)
                return
              }
              goTo(seg.fromNodeId)
              if (moved) setRef({ kind: 'arrow', from: moved.slice(0, 2), to: moved.slice(2, 4) })
            }}
          >
            {seg.text}
          </button>
        )
      })}
    </>
  )
}

/** UCI of a referenced move, played by `side` even if it is not that side's turn. */
function refMove(fen: string, san: string, side: 'w' | 'b'): string | null {
  return refPlayed(fen, san, side)?.uci ?? null
}

/** A referenced move played by `side`, with the position after it (for the move preview). */
function refPlayed(fen: string, san: string, side: 'w' | 'b') {
  const parts = fen.split(' ')
  parts[1] = side
  parts[3] = '-'
  return playSan(parts.join(' '), san)
}

/** The move played just before the start position, when the book names it. */
export function LastMoveLine() {
  const last = useLesson((s) => s.lesson?.lastMove)
  if (!last) return null
  return (
    <p className="my-2 font-sans text-sm text-ink-soft" data-testid="last-move">
      Last move played: <strong>{lastMoveLabel(last)}</strong>
    </p>
  )
}

/**
 * A variation as inline text: pre-comment, moves with their comments, and nested
 * alternatives in parentheses, like a book paragraph.
 */
/** Marks the move after which the reader could not go on (see ReadingNotes). */
export function StopMark() {
  return (
    <span
      className="mx-0.5 rounded-full bg-amber-100 px-1.5 text-xs font-bold text-amber-800"
      title="The next move on the page could not be read"
      aria-label="The next move on the page could not be read"
      data-testid="reading-stop"
    >
      !
    </span>
  )
}

/**
 * A line of moves with its comments. Its own moves run on like a book paragraph; each
 * alternative to one of them starts on a new line, indented under the move it replaces,
 * and the line goes on below it.
 */
export function InlineLine({ start, depth }: { start: MoveNode; depth: number }) {
  const tree = useLesson((s) => s.tree)!
  const lesson = useLesson((s) => s.lesson)!
  const stops = useMemo(() => noteNodeIds(lesson), [lesson])
  const hideSideLines = useLesson((s) => s.hideSideLines)
  const currentId = useLesson((s) => (s.hideSideLines ? s.currentId : ''))
  const rows: React.ReactNode[] = []
  let items: React.ReactNode[] = []
  const flush = (key: string) => {
    if (items.length) rows.push(<div key={`${key}-run`}>{items}</div>)
    items = []
  }
  let n: MoveNode | undefined = start
  let needNumber = true
  while (n) {
    const cur: MoveNode = n
    if (cur.preComment.length) {
      items.push(<CommentBlocks key={`${cur.id}-pre`} blocks={cur.preComment} inline />)
      needNumber = true
    }
    items.push(<MoveChip key={cur.id} n={cur} forceNumber={needNumber} bold={cur.isMainLine} />)
    if (stops.has(cur.id)) items.push(<StopMark key={`${cur.id}-stop`} />)
    needNumber = false
    if (cur.comment.length) {
      items.push(<CommentBlocks key={`${cur.id}-c`} blocks={cur.comment} inline />)
      needNumber = true
    }
    const parent = parentOf(tree, cur.id)
    const alternatives =
      parent?.children
        .slice(1)
        .filter((a) => !a.beforeMain && sideLineShown({ tree, hideSideLines, currentId }, a)) ?? []
    // The whole tree (depth -1) shows the alternatives to its first move right after it.
    if (
      (cur !== start || depth === -1) &&
      parent &&
      parent.children[0] === cur &&
      alternatives.length > 0
    ) {
      flush(cur.id)
      const d = (depth + 1) % DEPTH_TEXT.length
      for (const alt of alternatives) {
        rows.push(
          <div
            key={`${alt.id}-alt`}
            data-line={alt.id}
            className={`my-0.5 ml-1 border-l-2 pl-2.5 ${DEPTH_BORDER[d]} ${DEPTH_TEXT[d]}`}
          >
            <InlineLine start={alt} depth={depth + 1} />
          </div>,
        )
      }
      needNumber = true
    }
    n = cur.children[0]
  }
  flush('end')
  return <>{rows}</>
}

/** One alternative to a main-line move, shown as an indented paragraph. */
export function VariationParagraph({ start }: { start: MoveNode }) {
  // The line the board is in stands out, so a guess that opened it is easy to find.
  const active = useLesson(
    (s) =>
      !!s.tree && s.tree.byId.has(s.currentId) && variationStarts(s.tree, s.currentId)[0] === start,
  )
  return (
    <div
      className={`my-2 border-l-4 pl-3 leading-relaxed ${DEPTH_BORDER[0]} ${DEPTH_TEXT[0]} ${
        active ? 'rounded-r-lg bg-sunken py-1' : ''
      }`}
      data-variation={start.id}
      data-active={active || undefined}
    >
      <InlineLine start={start} depth={0} />
    </div>
  )
}
