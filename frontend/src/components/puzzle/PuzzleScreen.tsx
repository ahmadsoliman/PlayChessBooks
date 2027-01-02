// SPDX-License-Identifier: GPL-3.0-or-later
// /puzzle: one puzzle from a book's page, to solve on the board (docs/puzzles.md). A move is
// checked against the book's answer when the page gives one, and against Stockfish in the
// browser when it doesn't, or when the move isn't the book's: a move as good counts too.
import type { DrawShape } from '@lichess-org/chessground/draw'
import type { Key } from '@lichess-org/chessground/types'
import { Chess } from 'chess.js'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { savePuzzle } from '../../lib/books'
import { EngineWorker } from '../../lib/engine/EngineWorker'
import { pvToSan, type Score } from '../../lib/engine/uci'
import { pendingImport, setPendingImport } from '../../lib/importSource'
import { openPosition } from '../../lib/openPosition'
import { playSan, playUci, turnOf } from '../../lib/position'
import { answerLine, asGood, forMover, fromSquare } from '../../lib/puzzles'
import { pendingPuzzle, setPendingPuzzle, type PuzzleStart } from '../../lib/puzzleStart'
import { navigate } from '../../lib/router'
import { recordPuzzle } from '../../lib/study'
import { Board } from '../Board'
import { BUTTON, PRIMARY_BUTTON } from '../import/ImportFlow'
import { Link } from '../TopBar'
import { PUZZLE_TEXT as T } from './text'

const bookUrl = (p: PuzzleStart, after = false) =>
  `/book/${encodeURIComponent(p.bookId)}?page=${p.page}&${
    after
      ? `after=${encodeURIComponent(p.regionId)}&as=${p.round ?? 'puzzle'}`
      : `region=${encodeURIComponent(p.regionId)}`
  }`

export function PuzzleScreen() {
  const puzzle = pendingPuzzle()
  // Nothing to solve after a reload: the puzzle only lived in memory.
  useEffect(() => {
    if (!puzzle?.fen) navigate('/library', true)
  }, [puzzle])
  return puzzle?.fen ? <Solve key={`${puzzle.regionId}-${puzzle.fen}`} puzzle={puzzle} /> : null
}

type Status = 'solving' | 'checking' | 'solved' | 'shown'

/** Moves compared without their check marks: "Qh7+" and "Qh7" are one move. */
const same = (a: string, b: string) => a.replace(/[+#!?]/g, '') === b.replace(/[+#!?]/g, '')

const isMate = (fen: string) => new Chess(fen).isCheckmate()

/** Stockfish for this screen: one search at a time, in the order asked. */
function useEngine() {
  const engine = useRef<EngineWorker | null>(null)
  const queue = useRef<Promise<unknown>>(Promise.resolve())
  useEffect(() => () => engine.current?.terminate(), [])
  return useCallback((fen: string, ms = 1000) => {
    const run = queue.current.then(async () => {
      engine.current ??= new EngineWorker()
      let score: Score = { cp: 0 }
      let pv: string[] = []
      const best = await engine.current.search(fen, `movetime ${ms}`, (l) => {
        if (l.multipv === 1) {
          score = l.score
          pv = l.pv
        }
      })
      return { score, best, pv }
    })
    queue.current = run.catch(() => {})
    return run
  }, [])
}

function Solve({ puzzle }: { puzzle: PuzzleStart }) {
  const [start, setStart] = useState(puzzle.fen!)
  const mover = start.split(' ')[1] === 'b' ? 'b' : 'w'
  const found = useMemo(
    () => (puzzle.answer ? answerLine(start, puzzle.answer) : null),
    [puzzle, start],
  )
  // The book's moves fit this board only as they stand: another side to move means a misread.
  const line = found && found.side === mover ? found.moves : null
  const mismatch = !!found && found.side !== mover

  const [fen, setFen] = useState(start)
  const [ply, setPly] = useState(0)
  const [status, setStatus] = useState<Status>('solving')
  const [message, setMessage] = useState<string>(T.yourMove)
  const [misses, setMisses] = useState(0)
  const [firstTry, setFirstTry] = useState(true)
  const [lastMove, setLastMove] = useState<string | undefined>()
  const [reset, setReset] = useState(0)
  const [hint, setHint] = useState<string | null>(null)
  const [engineLine, setEngineLine] = useState<string | null>(null)
  const [userMoves, setUserMoves] = useState(0)
  const analyse = useEngine()

  // The engine looks at the start while the reader thinks.
  useEffect(() => {
    void analyse(start).catch(() => {})
  }, [analyse, start])

  const finish = useCallback(
    (how: 'solved' | 'shown', text: string) => {
      setStatus(how)
      setMessage(text)
      setHint(null)
      void savePuzzle(puzzle.bookId, puzzle.regionId, {
        result: how === 'solved' ? 'solved' : 'missed',
        fen: start,
        at: new Date().toISOString(),
      }).catch(() => {})
      if (how === 'solved') void recordPuzzle(firstTry && misses === 0).catch(() => {})
    },
    [puzzle, start, firstTry, misses],
  )

  const onMove = async (uci: string) => {
    if (status !== 'solving') return
    const played = playUci(fen, uci)
    if (!played) return setReset((n) => n + 1)
    setHint(null)
    const expected = line?.[ply]
    const show = (at: string, move?: string) => {
      setFen(at)
      setLastMove(move)
    }
    if (expected && same(played.san, expected)) {
      show(played.fen, played.uci)
      const reply = line![ply + 1]
      if (!reply || isMate(played.fen)) return finish('solved', `${T.right} ${T.solved}`)
      const answered = playSan(played.fen, reply)
      if (!answered) return finish('solved', `${T.right} ${T.solved}`)
      setMessage(T.right)
      window.setTimeout(() => {
        show(answered.fen, answered.uci)
        setPly(ply + 2)
        if (!line![ply + 2]) finish('solved', `${T.right} ${T.solved}`)
        else setMessage(T.reply(reply))
      }, 450)
      return
    }
    if (isMate(played.fen)) {
      show(played.fen, played.uci)
      return finish('solved', expected ? T.alsoGood(expected) : `${T.engineGood} ${T.solved}`)
    }
    // Not the book's move: as good, by the engine?
    setStatus('checking')
    setMessage(T.checking)
    show(played.fen, played.uci)
    const [before, after] = await Promise.all([analyse(fen), analyse(played.fen)])
    if (asGood(forMover(before.score, mover), forMover(after.score, mover))) {
      if (expected) return finish('solved', T.alsoGood(expected))
      const moves = userMoves + 1
      setUserMoves(moves)
      // A mate to find goes on until it is mate; any other task ends at the first good move.
      if (!puzzle.task.mateIn || moves >= puzzle.task.mateIn || !after.best)
        return finish('solved', `${T.engineGood} ${T.solved}`)
      const reply = playUci(played.fen, after.best)
      if (!reply) return finish('solved', `${T.engineGood} ${T.solved}`)
      window.setTimeout(() => {
        show(reply.fen, reply.uci)
        setStatus('solving')
        setMessage(`${T.engineGood} ${T.reply(reply.san)}`)
      }, 300)
      return
    }
    setMisses((n) => n + 1)
    setFirstTry(false)
    show(fen, lastMove)
    setReset((n) => n + 1)
    setStatus('solving')
    setMessage(misses + 1 >= 2 ? `${T.notThis} ${T.hintOffer}` : T.notThis)
  }

  const giveHint = async () => {
    setFirstTry(false)
    const expected = line?.[ply]
    if (expected) return setHint(fromSquare(fen, expected))
    const { best } = await analyse(fen)
    if (best) setHint(best.slice(0, 2))
  }

  const showAnswer = async () => {
    if (!line) {
      const { pv } = await analyse(start, 1500)
      setEngineLine(pvToSan(start, pv, 8))
    }
    finish('shown', '')
  }

  const recheck = () => {
    const source = pendingImport()
    setPendingPuzzle({ ...puzzle, recheck: true })
    if (source?.puzzle?.regionId === puzzle.regionId) {
      setPendingImport({ ...source, puzzle: { ...puzzle, recheck: true } })
      navigate('/import/review')
    } else navigate(bookUrl(puzzle))
  }

  const switchSide = () => {
    const parts = start.split(' ')
    parts[1] = parts[1] === 'b' ? 'w' : 'b'
    parts[3] = '-'
    const next = parts.join(' ')
    setPendingPuzzle({ ...puzzle, fen: next, side: parts[1] as 'w' | 'b' })
    setStart(next)
    setFen(next)
    setReset((n) => n + 1)
  }

  const done = status === 'solved' || status === 'shown'
  const next = () => navigate(bookUrl(puzzle, true))

  // H for a hint, N for the next puzzle.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return
      if ((e.target as Element | null)?.matches?.('input, textarea, select')) return
      if (e.key === 'h' && !done) void giveHint()
      else if (e.key === 'n' && done) next()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  const shapes: DrawShape[] = hint ? [{ orig: hint as Key, brush: 'green' }] : []
  if (status === 'shown' && line?.[ply]) {
    const from = fromSquare(fen, line[ply])
    const to = playSan(fen, line[ply])?.uci.slice(2, 4)
    if (from && to) shapes.push({ orig: from as Key, dest: to as Key, brush: 'green' })
  }

  const side = turnOf(start) === 'white' ? 'w' : 'b'
  const task = [
    puzzle.task.text ?? T.toMove(side),
    puzzle.task.mateIn && !/mate/i.test(puzzle.task.text ?? '')
      ? T.mateIn(puzzle.task.mateIn)
      : null,
  ]
    .filter(Boolean)
    .join(' · ')

  return (
    <div className="min-h-dvh bg-canvas text-ink">
      <header className="sticky top-0 z-30 border-b border-line-soft bg-canvas/90 backdrop-blur-md">
        <div className="flex flex-wrap items-center gap-2 px-2 py-1.5 sm:px-4">
          <Link
            to={bookUrl(puzzle)}
            className="rounded-full px-3 py-1.5 text-sm font-medium hover:bg-hover"
          >
            ← {T.back}
          </Link>
          <p className="min-w-0 flex-1 truncate text-sm text-ink-soft">
            {puzzle.bookTitle}, {T.page(puzzle.page)}
          </p>
        </div>
      </header>
      <main className="mx-auto grid max-w-6xl gap-5 px-3 py-4 sm:px-5 lg:grid-cols-[minmax(0,1fr)_22rem]">
        <div className="mx-auto w-full max-w-[min(100%,calc(100dvh-9rem))]">
          <div className="aspect-square rounded-md shadow-lift" data-testid="puzzle-board">
            <Board
              fen={fen}
              orientation={side === 'w' ? 'white' : 'black'}
              lastMove={lastMove}
              movableColor={status === 'solving' ? (side === 'w' ? 'white' : 'black') : null}
              shapes={shapes}
              onMove={(uci) => void onMove(uci)}
              resetKey={reset}
            />
          </div>
        </div>
        <section aria-label={T.number(puzzle.number)} className="flex flex-col gap-4">
          <div>
            <h1 className="font-book text-2xl font-semibold">{T.number(puzzle.number)}</h1>
            <p className="mt-1 text-lg font-medium" data-testid="puzzle-task">
              {task}
            </p>
          </div>
          <figure className="flex items-start gap-3">
            <img
              src={puzzle.preview}
              alt={T.printed}
              className="w-28 rounded border border-line bg-white object-contain"
            />
            <figcaption className="text-xs text-ink-faint">{T.printed}</figcaption>
          </figure>
          {mismatch && status === 'solving' && (
            <div
              role="alert"
              className="rounded-xl border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950"
            >
              <p>{T.mismatch}</p>
              <div className="mt-2 flex flex-wrap gap-2">
                <button className={BUTTON} onClick={switchSide}>
                  {T.switchSide}
                </button>
                <button className={BUTTON} onClick={recheck}>
                  {T.boardWrong}
                </button>
              </div>
            </div>
          )}
          {message && (
            <p
              role="status"
              data-testid="puzzle-message"
              className={`rounded-xl px-3 py-2 text-sm ${
                status === 'solved'
                  ? 'bg-emerald-50 text-emerald-900'
                  : message.startsWith(T.notThis)
                    ? 'bg-red-50 text-red-900'
                    : 'bg-surface text-ink-soft'
              }`}
            >
              {message}
            </p>
          )}
          {!done ? (
            <div className="flex flex-wrap gap-2">
              <button
                className={BUTTON}
                onClick={() => void giveHint()}
                disabled={status !== 'solving'}
              >
                {T.hint}
              </button>
              <button
                className={BUTTON}
                onClick={() => void showAnswer()}
                disabled={status === 'checking'}
              >
                {T.showAnswer}
              </button>
              <button className={BUTTON} onClick={recheck}>
                {T.boardWrong}
              </button>
            </div>
          ) : (
            <>
              <div
                className="rounded-xl border border-line bg-surface p-3 text-sm"
                data-testid="puzzle-answer"
              >
                {puzzle.answer ? (
                  <>
                    <p className="mb-1 font-semibold">{T.bookAnswer}</p>
                    <p className="font-book">{puzzle.answer}</p>
                  </>
                ) : (
                  <>
                    {engineLine && (
                      <>
                        <p className="mb-1 font-semibold">{T.engineAnswer}</p>
                        <p className="mb-2">{engineLine}</p>
                      </>
                    )}
                    <p className="text-ink-faint">{T.noBookAnswer}</p>
                  </>
                )}
              </div>
              <div className="flex flex-wrap gap-2">
                <button className={PRIMARY_BUTTON} onClick={next}>
                  {T.next}
                </button>
                <button
                  className={BUTTON}
                  onClick={() =>
                    openPosition(start, 'explore', {
                      title: `${puzzle.bookTitle}, ${T.page(puzzle.page)}`,
                      backTo: bookUrl(puzzle),
                    })
                  }
                >
                  {T.explore}
                </button>
                <Link to={bookUrl(puzzle)} className={BUTTON}>
                  {T.back}
                </Link>
              </div>
            </>
          )}
          <p className="hidden text-xs text-ink-faint lg:block">{T.keys}</p>
        </section>
      </main>
    </div>
  )
}
