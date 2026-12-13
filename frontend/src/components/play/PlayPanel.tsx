// SPDX-License-Identifier: GPL-3.0-or-later
import { previewProps } from '../../lib/movePreview'
import { useState } from 'react'
import { LEVELS } from '../../lib/engine/uci'
import { isUserNode } from '../../lib/exploreTree'
import { gamePgn } from '../../lib/game'
import { turnOf } from '../../lib/position'
import { isPositionOnly } from '../../lib/positionOnly'
import { useEngine } from '../../store/engineStore'
import { useLesson } from '../../store/lessonStore'
import { gameFen, usePlay } from '../../store/playStore'

/** Play vs computer: setup, move list and end card (PRD §12). */
export function PlayPanel() {
  const game = usePlay((s) => s.game)
  return <div className="h-full overflow-y-auto p-4">{game ? <GameView /> : <Setup />}</div>
}

function Setup() {
  const setup = usePlay((s) => s.setup)
  const { updateSetup, start } = usePlay.getState()
  if (!setup) return null
  const toMove = turnOf(setup.startFen) === 'white' ? 'White' : 'Black'
  return (
    <div className="space-y-4" data-testid="play-setup">
      <p className="text-sm text-ink-soft">
        Play this position against Stockfish. There is no score: turn the engine on during or after
        the game to judge your moves yourself. {toMove} is to move.
      </p>
      <fieldset>
        <legend className="mb-1 text-sm font-semibold">You play</legend>
        <div className="flex gap-2">
          {(['white', 'black'] as const).map((c) => (
            <label
              key={c}
              className={`flex cursor-pointer items-center gap-2 rounded-full border px-4 py-2 transition-colors ${
                setup.userColor === c
                  ? 'border-marker bg-marker text-on-marker'
                  : 'border-line hover:bg-hover'
              }`}
            >
              <input
                type="radio"
                name="side"
                checked={setup.userColor === c}
                onChange={() => updateSetup({ userColor: c })}
              />
              {c === 'white' ? 'White' : 'Black'}
            </label>
          ))}
        </div>
      </fieldset>
      <label className="block">
        <span className="mb-1 block text-sm font-semibold">
          Computer strength: {LEVELS[setup.level].label}
        </span>
        <input
          type="range"
          min={0}
          max={LEVELS.length - 1}
          value={setup.level}
          onChange={(e) => updateSetup({ level: Number(e.target.value) })}
          className="w-full"
          aria-label="Computer strength"
        />
      </label>
      <button
        onClick={() => {
          useLesson.setState({ orientation: setup.userColor })
          start()
        }}
        className="rounded-full bg-primary font-semibold px-4 py-2 text-on-primary hover:bg-primary-hover"
      >
        Start game
      </button>
    </div>
  )
}

function GameView() {
  const game = usePlay((s) => s.game)!
  const thinking = usePlay((s) => s.thinking)
  const { takeBack, resign, playAgain, switchSides, close } = usePlay.getState()
  const tree = useLesson((s) => s.tree)
  const lesson = useLesson((s) => s.lesson)
  const engineOn = useEngine((s) => s.enabled)
  const finalEval = useEngine((s) => (s.fen === gameFen(game) ? s.lines[0] : undefined))
  const [copied, setCopied] = useState(false)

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
      <ol className="flex flex-wrap gap-x-2 gap-y-1 font-mono text-sm" aria-label="Game moves">
        {game.moves.map((m, i) => {
          const before = i === 0 ? game.startFen : game.moves[i - 1].fen
          const white = turnOf(before) === 'white'
          const num = Number(before.split(' ')[5])
          return (
            <li key={i} className="flex items-center" {...previewProps(m.fen, m.uci)}>
              {(white || i === 0) && (
                <span className="mr-1 text-ink-faint">
                  {num}
                  {white ? '.' : '...'}
                </span>
              )}
              {m.san}
              {i < bookPlies && (
                <span className="ml-0.5 text-xs" title="Book move" aria-label="book move">
                  📖
                </span>
              )}
            </li>
          )
        })}
      </ol>
      {!game.result && (
        <div className="flex gap-2">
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
                useLesson.getState().setMode('study') // Explore for a position without a book
              }}
              className="rounded-full border border-line hover:bg-hover px-3 py-1 text-sm"
            >
              {lesson && isPositionOnly(lesson) ? 'Back to analysis' : 'Back to lesson'}
            </button>
          </div>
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
