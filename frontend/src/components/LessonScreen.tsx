// SPDX-License-Identifier: GPL-3.0-or-later
import type { DrawShape } from '@lichess-org/chessground/draw'
import type { Key } from '@lichess-org/chessground/types'
import { useEffect, useMemo, useState } from 'react'
import { useAnalysis } from '../hooks/useAnalysis'
import { useAutoplay } from '../hooks/useAutoplay'
import { useGameEnd } from '../hooks/useGameEnd'
import { useKeyboard } from '../hooks/useKeyboard'
import { useProgress } from '../hooks/useProgress'
import { useMoveSound } from '../hooks/useMoveSound'
import { ShortcutsSheet } from './ShortcutsSheet'
import { MovePreview } from './MovePreview'
import { FixMoveBar } from './FixMoveBar'
import { applyFix } from '../store/fixes'
import { useSaveUserMoves } from '../hooks/useSaveUserMoves'
import { useUrlSync } from '../hooks/useUrlSync'
import { useAuth } from '../lib/auth'
import { annotationShapes } from '../lib/brushes'
import { resultShapes } from '../lib/resultMarks'
import { moveNag } from '../lib/nag'
import { isLoadedPgn, isPositionOnly } from '../lib/positionOnly'
import { lessonBack } from '../lib/lessonPath'
import { freeLessonPlace, isFreeLesson } from '../lib/freeLessons'
import { isMemoryLesson } from '../lib/unsaved'
import { endOfLine, node } from '../lib/tree'
import { currentFen, introHidden, useLesson, type Mode } from '../store/lessonStore'
import { useEngine } from '../store/engineStore'
import { useEngineDefault } from '../hooks/useEngineDefault'
import { shownFen, usePlay } from '../store/playStore'
import { turnOf } from '../lib/position'
import { Board } from './Board'
import { EngineLines } from './EngineLines'
import { EvalBar } from './EvalBar'
import { GameEndNotice } from './GameEndNotice'
import { PlayPanel } from './play/PlayPanel'
import { ReadingNotes } from './ReadingNotes'
import { Controls } from './Controls'
import { ExplorePanel } from './explore/ExplorePanel'
import { LessonMenu } from './LessonMenu'
import { LessonTitle } from './LessonTitle'
import { LiveRegion } from './LiveRegion'
import { Link } from './TopBar'
import { StudyPanel } from './study/StudyPanel'
import { StudyToolbar } from './StudyToolbar'
import { CoachPanel } from './coach/CoachPanel'
import { useCoach } from '../store/coachStore'
import { openPaywall, useLocks } from '../lib/paywall'
import { LockBadge } from './billing/LockBadge'
import { ThemeToggle } from './ThemeToggle'
import { Tour } from './tour/Tour'
import { HelpButton } from './HelpButton'

const MODES: { id: Mode; label: string; disabled?: boolean }[] = [
  { id: 'study', label: 'Study' },
  { id: 'play', label: 'Play vs computer' },
  { id: 'explore', label: 'Explore' },
]

export function LessonScreen() {
  useSaveUserMoves()
  useKeyboard()
  useAutoplay()
  useUrlSync()
  useProgress()
  const s = useLesson()
  const lesson = s.lesson!
  const tree = s.tree!
  const signedIn = useAuth().status === 'signedIn'
  const positionOnly = isPositionOnly(lesson)
  // Opened from a book's page: back to it. A saved lesson opened any other way goes back to
  // the library, also when it was made from a book.
  const back = lessonBack()
  const modes = positionOnly ? MODES.filter((m) => m.id !== 'study') : MODES
  const cur = node(tree, s.currentId)
  const game = usePlay((p) => p.game)
  const setupFen = usePlay((p) => p.setup?.startFen)
  const thinking = usePlay((p) => p.thinking)
  const viewPly = usePlay((p) => p.viewPly)
  const playing = s.mode === 'play'
  useEngineDefault(s.mode)
  const fen = playing
    ? game
      ? shownFen(game, viewPly)
      : (setupFen ?? currentFen(s))
    : currentFen(s)
  const lastMove = playing
    ? game?.moves[(viewPly ?? game.moves.length) - 1]?.uci
    : s.temp?.moves.length
      ? s.temp.moves[s.temp.moves.length - 1].uci
      : cur.uci || undefined
  // At the start, the board marks the move that led to the diagram, when the book names it.
  const before = !playing && !s.temp && cur.id === tree.root.id ? lesson.lastMove : null
  const boardLastMove = before ? (before.from ?? before.to) + before.to : lastMove
  const movableColor = playing
    ? game && !game.result && !thinking && viewPly === null && turnOf(fen) === game.userColor
      ? game.userColor
      : null
    : 'both'
  useMoveSound(fen, lastMove)
  const result = useGameEnd()
  useAnalysis(fen, !!result)
  const engineLines = useEngine((e) => (e.enabled && e.fen === fen && !result ? e.lines : null))
  // The AI coach: for signed-in users, whenever the server has it.
  useEffect(() => {
    if (signedIn) void useCoach.getState().init()
  }, [signedIn])
  const coachShown = useCoach((c) => c.available) && signedIn && !playing
  // Without the plan the Coach button shows a lock and opens the offer; so does Study, except
  // on the lessons made with the free ones (and the sample and famous games).
  const locks = useLocks()
  const coachLocked = locks.coach
  const studyLocked = locks.study(lesson.id)
  const coachOpen = useCoach((c) => c.open) && coachShown && !coachLocked
  useEffect(() => {
    if (studyLocked && s.mode === 'study') useLesson.getState().setMode('explore')
  }, [studyLocked, s.mode])
  const [textExpanded, setTextExpanded] = useState(false)
  const [optionsOpen, setOptionsOpen] = useState(false)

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
    const marks = resultShapes(fen, result)
    out.push(...marks)
    if (playing) return out // a clean board while playing (PRD §12.2)
    const nag = !s.temp && moveNag(cur.nags)
    // A result badge takes the corner a move glyph would use, so the glyph gives way.
    if (nag && cur.uci && !marks.some((m) => m.orig === cur.uci.slice(2, 4))) {
      out.push({
        orig: cur.uci.slice(2, 4) as Key,
        customSvg: {
          html: `<circle cx="80" cy="20" r="17" fill="${nag.color}" stroke="white" stroke-width="3"/><text x="80" y="27" font-size="${nag.glyph.length > 1 ? 18 : 22}" font-family="sans-serif" font-weight="bold" text-anchor="middle" fill="white">${nag.glyph}</text>`,
        },
      })
    }
    // The intro's ideas wait, like its text, until "Read the author's intro" (or a move).
    if (
      s.mode === 'study' &&
      s.showIdeas &&
      !s.temp &&
      !introHidden({
        tree,
        lesson,
        currentId: cur.id,
        introShown: s.introShown,
        revealAll: s.revealAll,
        revealedMain: s.revealedMain,
      })
    )
      out.push(...annotationShapes(cur.annotations))
    const h = s.refHighlight
    if (h?.kind === 'arrow') out.push({ orig: h.from as Key, dest: h.to as Key, brush: 'ref' })
    if (h?.kind === 'square') out.push({ orig: h.square as Key, brush: 'refSquare' })
    if (s.hint?.nodeId === cur.id && cur.children[0] && s.mode === 'study' && !s.temp)
      out.push({ orig: cur.children[0].uci.slice(0, 2) as Key, brush: 'hint' })
    return out
  }, [
    cur,
    tree,
    lesson,
    s.introShown,
    s.revealAll,
    s.revealedMain,
    s.temp,
    s.refHighlight,
    s.mode,
    s.showIdeas,
    s.hint,
    engineLines,
    playing,
    fen,
    result,
  ])

  const selectMode = (mode: Mode) => {
    if (mode === 'study' && studyLocked) return openPaywall('study')
    if (mode === 'play' && s.mode !== 'play' && !usePlay.getState().game) {
      usePlay.getState().openSetup(currentFen(s), s.temp ? null : s.currentId)
    }
    s.setMode(mode)
  }

  const modeIndex = Math.max(
    0,
    modes.findIndex((m) => m.id === s.mode),
  )

  return (
    <div className="flex h-dvh flex-col bg-canvas text-ink">
      <header className="z-30 border-b border-line-soft bg-canvas/85 backdrop-blur-md">
        <div className="flex flex-wrap items-center gap-x-1.5 gap-y-1.5 px-2 py-1.5 sm:gap-x-3 sm:px-4 sm:py-1">
          {back ? (
            <Link to={back} aria-label="Back to the book" className={BACK}>
              <span aria-hidden="true">←</span>
              <span className="hidden sm:inline">Book</span>
            </Link>
          ) : (positionOnly && isMemoryLesson(lesson.id)) || isLoadedPgn(lesson) ? (
            <Link
              // A loaded PGN goes back to its last position, where the editor finds its moves.
              to={`/board?fen=${encodeURIComponent(endOfLine(s.bookTree!, lesson.root.id).fenAfter)}`}
              aria-label="Back to set up"
              className={BACK}
            >
              <span aria-hidden="true">←</span>
              <span className="hidden sm:inline">Set up</span>
            </Link>
          ) : isFreeLesson(lesson.id) ? (
            <Link
              to={`/free-books/${freeLessonPlace(lesson.id).book}#${freeLessonPlace(lesson.id).lesson}`}
              aria-label="Back to the book"
              className={BACK}
            >
              <span aria-hidden="true">←</span>
              <span className="hidden sm:inline">Book</span>
            </Link>
          ) : lesson.id.startsWith('game-') ? (
            <Link to={`/games/${lesson.id.slice(5)}`} aria-label="About this game" className={BACK}>
              <span aria-hidden="true">←</span>
              <span className="hidden sm:inline">Game</span>
            </Link>
          ) : signedIn ? (
            <Link to="/library" aria-label="Library" className={BACK}>
              <span aria-hidden="true">←</span>
              <span className="hidden sm:inline">Library</span>
            </Link>
          ) : (
            <Link to="/" aria-label="Home" className={BACK}>
              <span aria-hidden="true">←</span>
              <span className="hidden sm:inline">Home</span>
            </Link>
          )}
          <div className="flex min-w-0 flex-1 items-baseline gap-2 sm:flex-initial">
            <LessonTitle key={lesson.id} />
            {lesson.headers.Event && (
              <span className="hidden truncate text-sm text-ink-faint lg:inline">
                {lesson.headers.Event}
                {lesson.headers.Date ? ` ${lesson.headers.Date.slice(0, 4)}` : ''}
              </span>
            )}
          </div>
          <LessonMenu />
          <nav
            role="tablist"
            aria-label="Mode"
            data-tour="modes"
            className="relative order-last grid w-full rounded-full border border-line bg-sunken p-1 sm:order-none sm:ml-auto sm:w-[27rem]"
            style={{ gridTemplateColumns: `repeat(${modes.length}, minmax(0, 1fr))` }}
          >
            <span
              aria-hidden="true"
              className="absolute top-1 bottom-1 left-1 rounded-full bg-primary shadow-sm transition-transform duration-300 ease-[var(--ease-snap)]"
              style={{
                width: `calc((100% - 0.5rem) / ${modes.length})`,
                transform: `translateX(${modeIndex * 100}%)`,
              }}
            />
            {modes.map((m) => (
              <button
                key={m.id}
                role="tab"
                aria-selected={s.mode === m.id}
                aria-label={
                  m.id === 'study' && studyLocked ? `${m.label} (comes with the plan)` : m.label
                }
                disabled={m.disabled}
                onClick={() => selectMode(m.id)}
                className={`relative z-10 rounded-full px-2 py-1 text-sm font-semibold whitespace-nowrap transition-colors duration-300 ${
                  s.mode === m.id ? 'text-on-primary' : 'text-ink-soft hover:text-ink'
                } disabled:opacity-40`}
              >
                {m.id === 'play' ? (
                  <>
                    <span className="sm:hidden">Play</span>
                    <span className="hidden sm:inline">{m.label}</span>
                  </>
                ) : (
                  m.label
                )}
                {m.id === 'study' && studyLocked && <LockBadge className="top-0 right-1" />}
              </button>
            ))}
          </nav>
          {coachShown && (
            <button
              type="button"
              onClick={() =>
                coachLocked ? openPaywall('coach') : useCoach.getState().setOpen(!coachOpen)
              }
              aria-pressed={coachOpen}
              aria-label={coachLocked ? 'AI coach (comes with the plan)' : 'AI coach'}
              title="Ask the AI coach about this position"
              data-testid="coach-button"
              data-tour="coach"
              className="relative flex h-10 items-center gap-1 rounded-full px-2.5 text-sm sm:h-9 font-semibold text-ink-soft hover:bg-hover hover:text-ink aria-pressed:bg-marker aria-pressed:text-on-marker"
            >
              <span aria-hidden="true">✦</span>
              <span className="hidden sm:inline">Coach</span>
              {coachLocked && <LockBadge className="top-0.5 right-0" />}
            </button>
          )}
          <HelpButton label="Shortcuts and sound (?)" />
          <ThemeToggle className="sm:h-9 sm:w-9" />
        </div>
      </header>

      <main className="flex min-h-0 flex-1 flex-col lg:flex-row lg:gap-5 lg:px-5 lg:py-3">
        <section
          aria-label="Board"
          className="w-full shrink-0 px-2 pt-2 lg:flex lg:w-[min(calc(100dvh-7.25rem),58vw)] lg:min-h-0 lg:flex-col lg:p-0"
        >
          {/* On phones the board is kept short to leave room for the text; the controls
              under it still get the screen's full width. On wide screens the board takes the
              height left over by the controls, so the page fits the window without scrolling. */}
          <div className="lg:min-h-0 lg:flex-1 lg:[container-type:size]">
            <div
              className={`mx-auto flex transition-[max-width] duration-300 lg:h-[min(100cqh,calc(100cqw-1.625rem))] lg:w-fit lg:max-w-none ${
                textExpanded ? 'max-w-[30dvh]' : 'max-w-[min(100%,44dvh)]'
              }`}
            >
              <EvalBar orientation={s.orientation} fen={fen} result={result} />
              <div
                data-tour="board"
                className="min-w-0 flex-1 rounded-md shadow-lift lg:aspect-square lg:h-full lg:flex-none"
              >
                <Board
                  fen={fen}
                  orientation={s.orientation}
                  lastMove={boardLastMove}
                  movableColor={movableColor}
                  shapes={shapes}
                  onMove={
                    playing
                      ? usePlay.getState().userMove
                      : s.edit
                        ? (uci) => void applyFix(uci)
                        : s.playMove
                  }
                  resetKey={s.guessMisses}
                />
              </div>
            </div>
          </div>
          {!playing && <FixMoveBar />}
          <Controls fen={fen} over={!!result} />
        </section>

        <section
          aria-label={
            s.mode === 'study' ? "Author's explanation" : playing ? 'Play vs computer' : 'Explore'
          }
          className={`flex min-h-0 flex-1 flex-col overflow-y-auto rounded-t-2xl border-t border-line bg-surface shadow-lift lg:overflow-hidden lg:rounded-2xl lg:border ${
            // The game setup is short: its card fits it rather than filling the column.
            playing && !game ? 'lg:w-[27rem] lg:flex-none lg:self-start' : ''
          }`}
        >
          {/* Phones: one slim row for the sheet's handle and the study options. */}
          <div className="flex items-center border-b border-line-soft text-xs font-medium text-ink-soft lg:hidden">
            {s.mode === 'study' && (
              <button
                className="flex items-center gap-1 px-4 py-2"
                aria-expanded={optionsOpen}
                aria-controls="study-options"
                data-tour="study-options-button"
                onClick={() => setOptionsOpen((v) => !v)}
              >
                <span
                  aria-hidden="true"
                  className={`transition-transform ${optionsOpen ? 'rotate-90' : ''}`}
                >
                  ▸
                </span>
                Study options
              </button>
            )}
            <button
              className="ml-auto flex items-center gap-2 px-4 py-2"
              onClick={() => setTextExpanded((v) => !v)}
              aria-expanded={textExpanded}
            >
              <span aria-hidden="true" className="h-1 w-8 rounded-full bg-line-strong" />
              {textExpanded ? 'Bigger board' : 'More text'}
            </button>
          </div>
          {/* Explore shows the result after its moves (ExplorePanel). */}
          {result && s.mode === 'study' && <GameEndNotice result={result} fen={fen} />}
          <EngineLines fen={fen} result={result} />
          {!playing && <ReadingNotes />}
          {s.mode === 'study' && <StudyToolbar open={optionsOpen} />}
          {/* On a short phone the toolbars above can fill the sheet; the text keeps room for a
              few lines and the sheet scrolls instead. */}
          <div className="min-h-40 flex-1 lg:min-h-0">
            {s.mode === 'study' ? <StudyPanel /> : playing ? <PlayPanel /> : <ExplorePanel />}
          </div>
          {coachOpen && <CoachPanel />}
        </section>
      </main>
      <LiveRegion />
      {/* The tour is about Study: from Play or Explore it goes there first. */}
      <ShortcutsSheet
        screen="lesson"
        onTour={positionOnly || studyLocked ? null : () => selectMode('study')}
      />
      <Tour id="study" ready={s.mode === 'study' && !studyLocked && (!signedIn || locks.ready)} />
      <MovePreview orientation={s.orientation} />
    </div>
  )
}

const BACK =
  'inline-flex h-10 min-w-10 sm:h-9 sm:min-w-9 items-center justify-center gap-1.5 rounded-full px-2.5 text-sm font-medium text-ink-soft hover:bg-hover hover:text-ink'
