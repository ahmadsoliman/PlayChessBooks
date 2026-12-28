// SPDX-License-Identifier: GPL-3.0-or-later
import { useCoach } from '../store/coachStore'
import { useLesson } from '../store/lessonStore'

/**
 * Guess the move, auto-play and "Reveal all" (PRD §10.1, §10.3). Always shown on wide
 * screens; on phones only while `open` (the "Study options" button above the text).
 */
export function StudyToolbar({ open }: { open: boolean }) {
  return (
    <div
      id="study-options"
      data-tour="study-options"
      className={`border-b border-line-soft bg-sunken lg:block lg:bg-transparent ${open ? '' : 'hidden'}`}
    >
      <ToolbarItems />
    </div>
  )
}

const pill =
  'rounded-full border border-line px-3 py-0.5 font-medium hover:bg-hover aria-pressed:border-marker aria-pressed:bg-marker aria-pressed:text-on-marker'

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
          className="rounded-lg border border-line bg-surface px-1.5 py-0.5"
        >
          <option value="white">White</option>
          <option value="black">Black</option>
        </select>
      </label>
      <span className="flex items-center gap-1.5">
        {guess.enabled ? (
          // Guess mode: a toggle that plays the book's reply after each guess.
          <button
            onClick={() => setAutoplay({ reply: !autoplay.reply })}
            className={pill}
            aria-pressed={autoplay.reply}
            title="Play the other side's book move after your guess"
          >
            ▶ Auto-play replies
          </button>
        ) : (
          <button
            onClick={() => setAutoplay({ running: !autoplay.running })}
            className={pill}
            aria-pressed={autoplay.running}
          >
            {autoplay.running ? '❚❚ Pause' : '▶ Auto-play'}
          </button>
        )}
        <select
          aria-label={guess.enabled ? 'Reply speed' : 'Auto-play speed'}
          value={autoplay.delayMs}
          onChange={(e) => setAutoplay({ delayMs: Number(e.target.value) })}
          className="rounded-lg border border-line bg-surface px-1.5 py-0.5"
        >
          <option value={800}>Fast</option>
          <option value={1500}>Normal</option>
          <option value={3000}>Slow</option>
        </select>
      </span>
      <label className="ml-auto flex items-center gap-1.5 text-ink-soft">
        <input
          type="checkbox"
          checked={showIdeas}
          onChange={(e) => setShowIdeas(e.target.checked)}
        />
        Show author's ideas on the board
      </label>
      <label className="flex items-center gap-1.5 text-ink-soft">
        <input
          type="checkbox"
          checked={revealAll}
          onChange={(e) => setRevealAll(e.target.checked)}
        />
        Reveal all text
      </label>
      <HideSideLines className="text-ink-soft" />
      <CoachSettings />
    </div>
  )
}

/** "Hide side lines" (lib/sideLines.ts), in the study options and above Explore's moves. */
export function HideSideLines({ className = '' }: { className?: string }) {
  const hidden = useLesson((s) => s.hideSideLines)
  const setHidden = useLesson((s) => s.setHideSideLines)
  return (
    <label className={`flex items-center gap-1.5 ${className}`}>
      <input type="checkbox" checked={hidden} onChange={(e) => setHidden(e.target.checked)} />
      Hide side lines
    </label>
  )
}

/** The AI coach's setting, when the server has the coach. */
function CoachSettings() {
  const available = useCoach((c) => c.available)
  const missTips = useCoach((c) => c.missTips)
  if (!available) return null
  return (
    <label className="flex items-center gap-1.5 text-ink-soft">
      <input
        type="checkbox"
        checked={missTips}
        onChange={(e) => useCoach.getState().setMissTips(e.target.checked)}
      />
      Explain missed guesses
    </label>
  )
}
