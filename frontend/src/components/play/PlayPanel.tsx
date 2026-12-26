// SPDX-License-Identifier: GPL-3.0-or-later
import { previewProps } from '../../lib/movePreview'
import { useState } from 'react'
import { LEVELS, levelName } from '../../lib/engine/uci'
import { isUserNode } from '../../lib/exploreTree'
import { gamePgn } from '../../lib/game'
import { INITIAL_FEN, turnOf } from '../../lib/position'
import { navigate } from '../../lib/router'
import { isLoadedPgn, isPositionOnly } from '../../lib/positionOnly'
import { useEngine } from '../../store/engineStore'
import { useLesson } from '../../store/lessonStore'
import { gameFen, shownFen, usePlay, type Game } from '../../store/playStore'
import { analyse, type CoachRequest } from '../../lib/coach'
import { reviewGame, reviewRequest } from '../../lib/gameReview'
import { CoachCard } from '../coach/CoachCard'
import { useCoachOn } from '../../hooks/useCoachOn'

/** Play vs computer: setup, move list and end card (PRD §12). */
export function PlayPanel() {
  const game = usePlay((s) => s.game)
  return <div className="h-full overflow-y-auto p-4">{game ? <GameView /> : <Setup />}</div>
}

/** The same position, whatever the move counters say. */
const samePosition = (a: string, b: string) =>
  a.split(' ').slice(0, 4).join(' ') === b.split(' ').slice(0, 4).join(' ')

const OUTLINE =
  'rounded-full border border-line px-3 py-1 text-sm hover:bg-hover disabled:opacity-40'

/**
 * Reset board (back to the starting position of a game) and Edit position (the board editor,
 * on the position the board shows now).
 */
function BoardButtons({ fen, atStart }: { fen: string; atStart: boolean }) {
  const lesson = useLesson((s) => s.lesson)
  const reset = () => {
    // Moves still count as book moves when the lesson itself starts from the start position.
    const book = lesson && samePosition(lesson.startFen, INITIAL_FEN) ? lesson.root.id : null
    usePlay.getState().resetBoard(book)
  }
  const edit = () => {
    usePlay.getState().close()
    navigate(`/board?fen=${encodeURIComponent(fen)}`)
  }
  return (
    <>
      <button
        onClick={reset}
        disabled={atStart}
        className={OUTLINE}
        title="Start again from the starting position of a game"
      >
        Reset board
      </button>
      <button onClick={edit} className={OUTLINE} title="Set up this position in the board editor">
        Edit position
      </button>
    </>
  )
}

function Setup() {
  const setup = usePlay((s) => s.setup)
  const { updateSetup, start } = usePlay.getState()
  if (!setup) return null
  const toMove = turnOf(setup.startFen) === 'white' ? 'White' : 'Black'
  return (
    <div className="flex justify-center">
      <div className="w-full max-w-md space-y-5 lg:max-w-none lg:p-2" data-testid="play-setup">
        <div>
          <h2 className="font-book text-xl font-semibold tracking-tight">Play this position</h2>
          <p className="mt-1 text-sm text-ink-soft">
            {toMove} is to move. There is no score: turn the engine on during or after the game to
            judge your moves.
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            <BoardButtons
              fen={setup.startFen}
              atStart={samePosition(setup.startFen, INITIAL_FEN)}
            />
          </div>
        </div>

        <fieldset>
          <legend className="mb-2 text-xs font-semibold tracking-wide text-ink-faint uppercase">
            You play
          </legend>
          <div className="grid grid-cols-2 gap-2">
            {(['white', 'black'] as const).map((c) => {
              const on = setup.userColor === c
              const name = c === 'white' ? 'White' : 'Black'
              return (
                <label
                  key={c}
                  className={`flex cursor-pointer items-center gap-3 rounded-xl border-2 px-3 py-2.5 transition-colors ${
                    on
                      ? 'border-marker bg-marker/15'
                      : 'border-line hover:border-line-strong hover:bg-hover'
                  }`}
                >
                  <span
                    aria-hidden="true"
                    className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-line-strong text-2xl leading-none ${
                      c === 'white' ? 'bg-white text-neutral-900' : 'bg-neutral-900 text-white'
                    }`}
                  >
                    ♚
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block font-semibold">{name}</span>
                    <span className="block text-xs text-ink-soft">
                      {c === turnOf(setup.startFen) ? 'Moves first' : 'Moves second'}
                    </span>
                  </span>
                  <input
                    type="radio"
                    name="side"
                    checked={on}
                    onChange={() => updateSetup({ userColor: c })}
                    className="accent-[var(--primary)]"
                  />
                </label>
              )
            })}
          </div>
        </fieldset>

        <div>
          <div className="mb-2 flex items-baseline justify-between gap-2">
            <label
              htmlFor="play-strength"
              className="text-xs font-semibold tracking-wide text-ink-faint uppercase"
            >
              Computer strength
            </label>
            <span
              className="rounded-full bg-marker px-2.5 py-0.5 text-sm font-semibold text-on-marker"
              data-testid="play-level"
            >
              {levelName(LEVELS[setup.level])}
            </span>
          </div>
          <input
            id="play-strength"
            type="range"
            min={0}
            max={LEVELS.length - 1}
            value={setup.level}
            onChange={(e) => updateSetup({ level: Number(e.target.value) })}
            className="w-full accent-[var(--primary)]"
            aria-label="Computer strength"
            aria-valuetext={levelName(LEVELS[setup.level])}
          />
          <div aria-hidden="true" className="mt-1 flex justify-between px-[7px]">
            {LEVELS.map((l, i) => (
              <span
                key={l.label}
                className={`h-1.5 w-1.5 rounded-full ${i <= setup.level ? 'bg-primary' : 'bg-line'}`}
              />
            ))}
          </div>
          <div className="mt-1 flex justify-between text-xs text-ink-faint">
            <span>{levelName(LEVELS[0])}</span>
            <span>{levelName(LEVELS[LEVELS.length - 1])}</span>
          </div>
          <p className="mt-1 text-xs text-ink-faint">Elo numbers are rough estimates.</p>
        </div>

        <button
          onClick={() => {
            useLesson.setState({ orientation: setup.userColor })
            start()
          }}
          className="w-full rounded-full bg-primary px-4 py-2.5 font-semibold text-on-primary hover:bg-primary-hover"
        >
          Start game
        </button>
      </div>
    </div>
  )
}

function GameView() {
  const game = usePlay((s) => s.game)!
  const thinking = usePlay((s) => s.thinking)
  const viewPly = usePlay((s) => s.viewPly)
  const { takeBack, resign, playAgain, switchSides, close, viewAt } = usePlay.getState()
  const tree = useLesson((s) => s.tree)
  const lesson = useLesson((s) => s.lesson)
  const noBook = !!lesson && (isPositionOnly(lesson) || isLoadedPgn(lesson))
  const engineOn = useEngine((s) => s.enabled)
  const finalEval = useEngine((s) => (s.fen === gameFen(game) ? s.lines[0] : undefined))
  const [copied, setCopied] = useState(false)
  const coachOn = useCoachOn()

  // How many moves still follow the lesson's book tree.
  let bookPlies = 0
  if (tree && game.bookNodeId) {
    let n = tree.byId.get(game.bookNodeId)
    for (const m of game.moves) {
      n = n?.children.find((c) => c.uci === m.uci && !isUserNode(c))
      if (!n) break
      bookPlies++
    }
  }

  // The game can be opened in Explore as your line when it started from a move of the tree.
  const base = game.bookNodeId && tree?.byId.has(game.bookNodeId) ? game.bookNodeId : null
  const analyse = () => {
    if (!base) return
    close()
    const l = useLesson.getState()
    const end = l.addLine(
      base,
      game.moves.map((m) => m.uci),
    )
    l.setMode('explore')
    if (end) l.goTo(end)
  }

  const fen = gameFen(game)
  const boardButtons = (
    <BoardButtons
      fen={shownFen(game, viewPly)}
      atStart={samePosition(game.startFen, INITIAL_FEN) && !game.moves.length}
    />
  )
  const yourTurn = turnOf(fen) === game.userColor

  const copyPgn = async () => {
    const pgn = gamePgn(
      game.startFen,
      game.moves,
      {
        Event: `PlayChessBooks: ${lesson?.title ?? 'training'}`,
        White: game.userColor === 'white' ? 'You' : 'Stockfish',
        Black: game.userColor === 'black' ? 'You' : 'Stockfish',
      },
      game.result?.score ?? '*',
    )
    await navigator.clipboard?.writeText(pgn)
    setCopied(true)
    setTimeout(() => setCopied(false), 2000)
  }

  return (
    <div className="space-y-3" data-testid="play-game">
      <p className="text-sm" role="status">
        {game.result
          ? game.result.reason
          : thinking
            ? 'Computer is thinking…'
            : yourTurn
              ? 'Your move.'
              : ''}
      </p>
      <ol className="flex flex-wrap items-center gap-y-1 text-sm" aria-label="Game moves">
        {game.moves.map((m, i) => {
          const before = i === 0 ? game.startFen : game.moves[i - 1].fen
          const white = turnOf(before) === 'white'
          const num = Number(before.split(' ')[5])
          const current = i + 1 === (viewPly ?? game.moves.length)
          return (
            <li key={i} className="flex items-center">
              {(white || i === 0) && (
                <span className="mr-0.5 ml-1.5 text-ink-faint first:ml-0">
                  {num}
                  {white ? '.' : '...'}
                </span>
              )}
              <button
                onClick={() => viewAt(i + 1)}
                {...previewProps(m.fen, m.uci)}
                aria-current={current ? 'step' : undefined}
                title={`Look at the position after ${m.san}`}
                className={`rounded px-1 py-0.5 font-semibold whitespace-nowrap transition-colors hover:bg-hover ${
                  current
                    ? 'bg-marker text-on-marker shadow-[0_0_0_2px_var(--marker)] hover:bg-marker'
                    : ''
                }`}
              >
                {m.san}
                {i < bookPlies && (
                  <span className="ml-0.5 text-xs" title="Book move" aria-label="book move">
                    📖
                  </span>
                )}
              </button>
            </li>
          )
        })}
      </ol>
      {viewPly !== null && (
        <div
          className="flex flex-wrap items-center gap-2 rounded-xl border border-sky-300 bg-sky-50 px-3 py-2 text-sm"
          role="status"
          data-testid="play-looking-back"
        >
          <span className="flex-1">
            {viewPly === 0 ? 'Looking at the start position.' : 'Looking back at an earlier move.'}{' '}
            {!game.result && 'The game waits for you.'}
          </span>
          <button
            onClick={() => viewAt(null)}
            className="rounded-full bg-primary px-3 py-1 font-semibold text-on-primary hover:bg-primary-hover"
          >
            Back to the game
          </button>
        </div>
      )}
      {coachOn && !game.result && yourTurn && !thinking && viewPly === null && (
        // One question per position: the card starts over when the position changes.
        <CoachCard
          key={fen}
          label="What should I think about?"
          build={() => Promise.resolve(planRequest(game, fen))}
          testid="coach-plan"
        />
      )}
      {!game.result && (
        <div className="flex flex-wrap gap-2">
          <button
            onClick={takeBack}
            disabled={!game.moves.length}
            className="rounded-full border border-line px-3 py-1 text-sm disabled:opacity-40"
          >
            Take back
          </button>
          <button onClick={resign} className="rounded-full border border-line px-3 py-1 text-sm">
            Resign
          </button>
          {boardButtons}
        </div>
      )}
      {game.result && (
        <div className="rounded-2xl border border-line bg-sunken p-4" data-testid="end-card">
          <div className="text-2xl font-bold">{game.result.score}</div>
          <p className="mb-2 text-sm">{game.result.reason}</p>
          {engineOn && finalEval && (
            <p className="mb-2 text-sm text-ink-soft">
              Final evaluation:{' '}
              {'mate' in finalEval.score
                ? `#${finalEval.score.mate}`
                : (finalEval.score.cp / 100).toFixed(2)}
            </p>
          )}
          <div className="flex flex-wrap gap-2">
            <button
              onClick={copyPgn}
              className="rounded-full bg-primary font-semibold px-3 py-1 text-sm text-on-primary"
            >
              {copied ? 'Copied!' : 'Copy game PGN'}
            </button>
            {base && game.moves.length > 0 && (
              <button
                onClick={analyse}
                className="rounded-full border border-line hover:bg-hover px-3 py-1 text-sm"
              >
                Analyse in Explore
              </button>
            )}
            <button
              onClick={playAgain}
              className="rounded-full border border-line hover:bg-hover px-3 py-1 text-sm"
            >
              Play again
            </button>
            <button
              onClick={() => {
                useLesson.setState({ orientation: game.userColor === 'white' ? 'black' : 'white' })
                switchSides()
              }}
              className="rounded-full border border-line hover:bg-hover px-3 py-1 text-sm"
            >
              Switch sides
            </button>
            <button
              onClick={() => {
                close()
                // Explore for a position or a game without a book.
                useLesson.getState().setMode(noBook ? 'explore' : 'study')
              }}
              className="rounded-full border border-line hover:bg-hover px-3 py-1 text-sm"
            >
              {noBook ? 'Back to analysis' : 'Back to lesson'}
            </button>
            {boardButtons}
          </div>
          {coachOn &&
            game.moves.some(
              (_, i) => turnOf(i ? game.moves[i - 1].fen : game.startFen) === game.userColor,
            ) && (
              <div className="mt-3">
                <CoachCard
                  key={game.moves.length}
                  label="Review my game"
                  build={(note, signal) => reviewBuild(game, note, signal)}
                  testid="coach-review"
                />
              </div>
            )}
        </div>
      )}
      {!game.result && (
        <button onClick={close} className="text-sm text-ink-faint underline">
          New game setup
        </button>
      )}
    </div>
  )
}

async function planRequest(game: Game, fen: string): Promise<CoachRequest> {
  return {
    kind: 'plan',
    positions: [{ id: 'now', fen, label: 'the game now, your move', engine: await analyse(fen) }],
    focus: 'now',
    bookText: [],
    side: game.userColor === 'white' ? 'w' : 'b',
  }
}

async function reviewBuild(
  game: Game,
  note: (text: string) => void,
  signal: AbortSignal,
): Promise<CoachRequest | null> {
  const review = await reviewGame(
    game,
    (f, ms) => {
      if (signal.aborted) return Promise.reject(new DOMException('stopped', 'AbortError'))
      return analyse(f, ms)
    },
    (done, total) => note(`Checking your moves… ${done}/${total}`),
  )
  return review.mistakes.length ? reviewRequest(game, review) : null
}
