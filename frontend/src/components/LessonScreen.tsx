// SPDX-License-Identifier: GPL-3.0-or-later
import type { DrawShape } from '@lichess-org/chessground/draw'
import type { Key } from '@lichess-org/chessground/types'
import { useMemo, useState } from 'react'
import { useAnalysis } from '../hooks/useAnalysis'
import { useAutoplay } from '../hooks/useAutoplay'
import { useKeyboard } from '../hooks/useKeyboard'
import { useUrlSync } from '../hooks/useUrlSync'
import { annotationShapes } from '../lib/brushes'
import { moveNag } from '../lib/nag'
import { isPositionOnly } from '../lib/positionOnly'
import { node } from '../lib/tree'
import { currentFen, useLesson, type Mode } from '../store/lessonStore'
import { useEngine } from '../store/engineStore'
import { gameFen, usePlay } from '../store/playStore'
import { turnOf } from '../lib/position'
import { Board } from './Board'
import { EngineLines } from './EngineLines'
import { EvalBar } from './EvalBar'
import { PlayPanel } from './play/PlayPanel'
import { Controls } from './Controls'
import { ExplorePanel } from './explore/ExplorePanel'
import { LessonMenu } from './LessonMenu'
import { LiveRegion } from './LiveRegion'
import { Link } from './TopBar'
import { StudyPanel } from './study/StudyPanel'
import { StudyToolbar } from './StudyToolbar'

const MODES: { id: Mode; label: string; disabled?: boolean }[] = [
  { id: 'study', label: 'Study' },
  { id: 'play', label: 'Play vs computer' },
  { id: 'explore', label: 'Explore' },
]

export function LessonScreen() {
  useKeyboard()
  useAutoplay()
  useUrlSync()
  const s = useLesson()
  const lesson = s.lesson!
  const tree = s.tree!
  const positionOnly = isPositionOnly(lesson)
  const modes = positionOnly ? MODES.filter((m) => m.id !== 'study') : MODES
  const cur = node(tree, s.currentId)
  const game = usePlay((p) => p.game)
  const setupFen = usePlay((p) => p.setup?.startFen)
  const thinking = usePlay((p) => p.thinking)
  const playing = s.mode === 'play'
  const fen = playing ? (game ? gameFen(game) : (setupFen ?? currentFen(s))) : currentFen(s)
  const lastMove = playing
    ? game?.moves.at(-1)?.uci
    : s.temp?.moves.length
      ? s.temp.moves[s.temp.moves.length - 1].uci
      : cur.uci || undefined
  const movableColor = playing
    ? game && !game.result && !thinking && turnOf(fen) === game.userColor
      ? game.userColor
      : null
    : 'both'
  useAnalysis(fen)
  const engineLines = useEngine((e) => (e.enabled && e.fen === fen ? e.lines : null))
  const [textExpanded, setTextExpanded] = useState(false)

  const shapes = useMemo<DrawShape[]>(() => {
    const out: DrawShape[] = []
    engineLines?.slice(0, 2).forEach((l, i) => {
      const uci = l.pv[0]
      if (uci)
        out.push({
          orig: uci.slice(0, 2) as Key,
          dest: uci.slice(2, 4) as Key,
          brush: i ? 'engine2' : 'engine1',
        })
    })
    if (playing) return out // a clean board while playing (PRD §12.2)
    const nag = !s.temp && moveNag(cur.nags)
    if (nag && cur.uci) {
      out.push({
        orig: cur.uci.slice(2, 4) as Key,
        customSvg: {
          html: `<circle cx="80" cy="20" r="17" fill="${nag.color}" stroke="white" stroke-width="3"/><text x="80" y="27" font-size="${nag.glyph.length > 1 ? 18 : 22}" font-family="sans-serif" font-weight="bold" text-anchor="middle" fill="white">${nag.glyph}</text>`,
        },
      })
    }
    if (s.mode === 'study' && s.showIdeas && !s.temp) out.push(...annotationShapes(cur.annotations))
    const h = s.refHighlight
    if (h?.kind === 'arrow') out.push({ orig: h.from as Key, dest: h.to as Key, brush: 'ref' })
    if (h?.kind === 'square') out.push({ orig: h.square as Key, brush: 'refSquare' })
    return out
  }, [cur, s.temp, s.refHighlight, s.mode, s.showIdeas, engineLines, playing])

  const selectMode = (mode: Mode) => {
    if (mode === 'play' && s.mode !== 'play' && !usePlay.getState().game) {
      usePlay.getState().openSetup(currentFen(s), s.temp ? null : s.currentId)
    }
    s.setMode(mode)
  }

  return (
    <div className="flex h-dvh flex-col bg-stone-100 text-stone-900">
      <header className="flex flex-wrap items-center gap-x-2 gap-y-1 border-b border-stone-300 bg-white px-2 py-2 sm:gap-x-4 sm:px-4">
        {positionOnly ? (
          <Link
            to={`/board?fen=${encodeURIComponent(lesson.startFen)}`}
            aria-label="Back to set up"
            className="rounded-md px-2 py-1.5 text-sm hover:bg-stone-200"
          >
            ←<span className="hidden sm:inline"> Set up</span>
          </Link>
        ) : (
          <Link
            to="/library"
            aria-label="Library"
            className="rounded-md px-2 py-1.5 text-sm hover:bg-stone-200"
          >
            ←<span className="hidden sm:inline"> Library</span>
          </Link>
        )}
        <h1 className="min-w-0 truncate text-base font-bold lg:text-lg">{lesson.title}</h1>
        {lesson.headers.Event && (
          <span className="hidden text-sm text-stone-500 italic lg:inline">
            {lesson.headers.Event}
            {lesson.headers.Date ? ` ${lesson.headers.Date.slice(0, 4)}` : ''}
          </span>
        )}
        <LessonMenu />
        <nav role="tablist" aria-label="Mode" className="ml-auto flex gap-1">
          {modes.map((m) => (
            <button
              key={m.id}
              role="tab"
              aria-selected={s.mode === m.id}
              disabled={m.disabled}
              title={m.disabled ? 'Coming in milestone M2' : undefined}
              onClick={() => selectMode(m.id)}
              className={`rounded-md px-3 py-1.5 text-sm ${
                s.mode === m.id ? 'bg-stone-800 text-white' : 'hover:bg-stone-200'
              } disabled:opacity-40 disabled:hover:bg-transparent`}
            >
              {m.label}
            </button>
          ))}
        </nav>
      </header>

      <main className="flex min-h-0 flex-1 flex-col lg:flex-row lg:gap-4 lg:p-4">
        <section
          aria-label="Board"
          className={`mx-auto w-full shrink-0 lg:mx-0 lg:w-[min(calc(100dvh-9rem),58vw)] ${
            textExpanded ? 'max-w-[38dvh]' : 'max-w-[min(100vw,55dvh)]'
          } lg:max-w-none`}
        >
          <div className="flex">
            <EvalBar orientation={s.orientation} fen={fen} />
            <div className="min-w-0 flex-1">
              <Board
                fen={fen}
                orientation={s.orientation}
                lastMove={lastMove}
                movableColor={movableColor}
                shapes={shapes}
                onMove={playing ? usePlay.getState().userMove : s.playMove}
              />
            </div>
          </div>
          <Controls />
        </section>

        <section
          aria-label={
            s.mode === 'study' ? "Author's explanation" : playing ? 'Play vs computer' : 'Explore'
          }
          className="flex min-h-0 flex-1 flex-col overflow-hidden border-t border-stone-300 bg-white lg:rounded-lg lg:border"
        >
          <button
            className="border-b border-stone-200 py-1 text-xs text-stone-500 lg:hidden"
            onClick={() => setTextExpanded((v) => !v)}
            aria-expanded={textExpanded}
          >
            {textExpanded ? '▼ Bigger board' : '▲ More text'}
          </button>
          <EngineLines fen={fen} />
          {s.mode === 'study' && <StudyToolbar />}
          <div className="min-h-0 flex-1">
            {s.mode === 'study' ? <StudyPanel /> : playing ? <PlayPanel /> : <ExplorePanel />}
          </div>
        </section>
      </main>
      <LiveRegion />
    </div>
  )
}
