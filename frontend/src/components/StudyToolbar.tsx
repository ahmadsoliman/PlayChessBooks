// SPDX-License-Identifier: GPL-3.0-or-later
import { useLesson } from '../store/lessonStore'

/** Guess the move, auto-play and "Reveal all" (PRD §10.1, §10.3). */
export function StudyToolbar() {
  return (
    <>
      <details className="border-b border-stone-200 lg:hidden">
        <summary className="cursor-pointer px-4 py-1.5 text-sm text-stone-600">
          Study options
        </summary>
        <ToolbarItems />
      </details>
      <div className="hidden border-b border-stone-200 lg:block">
        <ToolbarItems />
      </div>
    </>
  )
}

function ToolbarItems() {
  const guess = useLesson((s) => s.guess)
  const setGuess = useLesson((s) => s.setGuess)
  const autoplay = useLesson((s) => s.autoplay)
  const setAutoplay = useLesson((s) => s.setAutoplay)
  const revealAll = useLesson((s) => s.revealAll)
  const setRevealAll = useLesson((s) => s.setRevealAll)
  const showIdeas = useLesson((s) => s.showIdeas)
  const setShowIdeas = useLesson((s) => s.setShowIdeas)
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-2 text-sm">
      <label className="flex items-center gap-1.5">
        <input
          type="checkbox"
          checked={guess.enabled}
          onChange={(e) => setGuess({ enabled: e.target.checked })}
        />
        Guess the move as
        <select
          aria-label="Side to guess"
          value={guess.side}
          onChange={(e) => setGuess({ side: e.target.value as 'white' | 'black' })}
          className="rounded border border-stone-300 bg-white px-1"
        >
          <option value="white">White</option>
          <option value="black">Black</option>
        </select>
      </label>
      <span className="flex items-center gap-1.5">
        <button
          onClick={() => setAutoplay({ running: !autoplay.running })}
          className="rounded border border-stone-300 px-2 py-0.5 hover:bg-stone-100"
          aria-pressed={autoplay.running}
        >
          {autoplay.running ? '❚❚ Pause' : '▶ Auto-play'}
        </button>
        <select
          aria-label="Auto-play speed"
          value={autoplay.delayMs}
          onChange={(e) => setAutoplay({ delayMs: Number(e.target.value) })}
          className="rounded border border-stone-300 bg-white px-1"
        >
          <option value={800}>Fast</option>
          <option value={1500}>Normal</option>
          <option value={3000}>Slow</option>
        </select>
      </span>
      <label className="ml-auto flex items-center gap-1.5 text-stone-600">
        <input
          type="checkbox"
          checked={showIdeas}
          onChange={(e) => setShowIdeas(e.target.checked)}
        />
        Show author's ideas on the board
      </label>
      <label className="flex items-center gap-1.5 text-stone-600">
        <input
          type="checkbox"
          checked={revealAll}
          onChange={(e) => setRevealAll(e.target.checked)}
        />
        Reveal all text
      </label>
    </div>
  )
}
