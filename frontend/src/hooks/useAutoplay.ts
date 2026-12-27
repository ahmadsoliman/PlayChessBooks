// SPDX-License-Identifier: GPL-3.0-or-later
import { useEffect } from 'react'
import { shownChildren } from '../lib/sideLines'
import { node } from '../lib/tree'
import { awaitingGuess, replyDue, useLesson } from '../store/lessonStore'

/** Step through the current line; pause on comments, forks and guesses (PRD §10.3). */
export function useAutoplay() {
  const running = useLesson((s) => s.autoplay.running)
  const delay = useLesson((s) => s.autoplay.delayMs)
  const currentId = useLesson((s) => s.currentId)
  const due = useLesson(replyDue)
  useEffect(() => {
    if (!running) return
    const id = setTimeout(() => {
      const s = useLesson.getState()
      if (!s.tree || s.temp || awaitingGuess(s)) return s.setAutoplay({ running: false })
      const next = node(s.tree, s.currentId).children[0]
      if (!next) return s.setAutoplay({ running: false })
      s.next()
      if (next.comment.length || shownChildren(s, next).length > 1 || !next.children.length) {
        s.setAutoplay({ running: false })
      }
    }, delay)
    return () => clearTimeout(id)
  }, [running, delay, currentId])

  // Guess the move: after the user's guess, play the book's reply for the other side.
  useEffect(() => {
    if (!due) return
    const id = setTimeout(() => useLesson.getState().playReply(), delay)
    return () => clearTimeout(id)
  }, [due, delay, currentId])
}
