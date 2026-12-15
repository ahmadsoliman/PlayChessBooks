// SPDX-License-Identifier: GPL-3.0-or-later
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import fixture from '../fixtures/bishop-vs-pawns.lesson.json'
import { node } from '../lib/tree'
import type { Lesson } from '../types/lesson'
import {
  atLessonEnd,
  awaitingGuess,
  currentFen,
  guessScore,
  introHidden,
  replyDue,
  retryTargets,
  useLesson,
} from './lessonStore'

const s = () => useLesson.getState()
const cur = () => node(s().tree!, s().currentId)

beforeEach(() => {
  // Most tests read the book without Guess the move; its own tests turn it on.
  useLesson.setState({ guess: { enabled: false, side: 'white' } })
  s().load(fixture as Lesson)
})

describe('navigation', () => {
  it('steps forward and back along the main line', () => {
    s().next()
    s().next()
    expect(cur().san).toBe('Kg5')
    s().prev()
    expect(cur().san).toBe('Ke7')
    s().end()
    expect(cur().san).toBe('Kg6')
    s().home()
    expect(cur()).toBe(s().tree!.root)
  })

  it('enters a variation and goes back to the split', () => {
    s().next() // 1...Ke7
    s().enterVariation() // 2. Kg6!
    expect(cur().san).toBe('Kg6')
    s().next() // Kf8 (main of the variation)
    s().backToSplit()
    expect(cur().san).toBe('Ke7')
  })

  it('back to main line jumps out of nested variations', () => {
    s().next()
    s().enterVariation() // 2. Kg6
    s().enterVariation() // 2... Bf7+
    s().next()
    s().backToMainLine()
    // To the main-line move itself (it has been shown), not the position before it.
    expect(cur().san).toBe('Kg5')
    expect(cur().isMainLine).toBe(true)
  })
})

describe('hidden text', () => {
  it('reveals book blocks only as they are reached', () => {
    expect(s().revealedMain).toBe(0)
    s().next()
    expect(s().revealedMain).toBe(1)
    s().prev()
    expect(s().revealedMain).toBe(1) // never hides again
  })

  it('reveals the main move a variation replaces', () => {
    s().next()
    s().enterVariation() // 2. Kg6 (alternative to 2. Kg5)
    expect(s().revealedMain).toBe(2)
  })
})

describe('board moves', () => {
  it('follows the book when the move exists', () => {
    s().playMove('d7e7')
    expect(cur().san).toBe('Ke7')
    s().playMove('h5g6') // the alternative
    expect(cur().san).toBe('Kg6')
  })

  it('starts an off-book line otherwise, and goes back to the book', () => {
    s().playMove('d7c7')
    expect(s().temp?.moves.map((m) => m.san)).toEqual(['Kc7'])
    s().playMove('h5g6')
    expect(currentFen(s())).toContain('6K1')
    s().prev()
    expect(s().temp?.moves).toHaveLength(1)
    s().clearTemp()
    expect(s().temp).toBeNull()
    expect(cur()).toBe(s().tree!.root)
  })

  it('ignores illegal moves', () => {
    s().playMove('d7d1')
    expect(s().temp).toBeNull()
    expect(cur()).toBe(s().tree!.root)
  })
})

describe('guess the move', () => {
  it('waits for the guess, then shows the book move with feedback', () => {
    s().setGuess({ enabled: true, side: 'black' })
    expect(awaitingGuess(s())).toBe(true)
    s().next() // blocked
    expect(cur()).toBe(s().tree!.root)
    s().playMove('d7c7') // in no line of the book: guess again
    expect(cur()).toBe(s().tree!.root)
    expect(s().guessFeedback).toMatchObject({ kind: 'miss', played: 'Kc7' })
    expect(s().guessMisses).toBe(1)
    expect(s().temp).toBeNull()
    expect(awaitingGuess(s())).toBe(true)
    s().playMove('d7e7')
    expect(cur().san).toBe('Ke7')
    expect(s().guessFeedback?.kind).toBe('match')
    s().next() // White's move: no guess needed
    expect(cur().san).toBe('Kg5')
    expect(awaitingGuess(s())).toBe(true)
    s().playMove('e7f7')
    expect(s().guessFeedback?.kind).toBe('match')
  })

  it('recognizes a book alternative', () => {
    s().next()
    s().setGuess({ enabled: true, side: 'white' })
    s().playMove('h5g6')
    expect(s().guessFeedback).toMatchObject({ kind: 'alternative', played: 'Kg6', book: 'Kg5' })
    // The side line opens; the main move stays hidden so it can still be guessed.
    expect(cur().san).toBe('Kg6')
    expect(cur().isMainLine).toBe(false)
    expect(s().revealedMain).toBe(1)
    expect(s().seenAlternatives).toEqual([cur().id])
    expect(awaitingGuess(s())).toBe(false)
    s().next() // step through the side line
    expect(cur().san).toBe('Kf8')
    expect(s().revealedMain).toBe(1)
    s().backToMainLine()
    expect(cur().san).toBe('Ke7')
    expect(awaitingGuess(s())).toBe(true)
    s().playMove('h5g5')
    expect(s().guessFeedback?.kind).toBe('match')
    expect(s().revealedMain).toBe(2)
  })

  it('is on by default', () => {
    useLesson.setState(useLesson.getInitialState())
    s().load(fixture as Lesson)
    expect(s().guess.enabled).toBe(true)
    expect(awaitingGuess(s())).toBe(true)
  })

  it('asks again for moves already seen when the user steps back', () => {
    s().end() // the whole lesson has been read
    s().setGuess({ enabled: true, side: 'black' })
    s().home()
    expect(awaitingGuess(s())).toBe(true)
    s().next() // blocked
    expect(cur()).toBe(s().tree!.root)
    s().playMove('d7e7')
    expect(s().guessFeedback?.kind).toBe('match')
    s().prev()
    expect(awaitingGuess(s())).toBe(true)
  })

  it('end stops at the next guess', () => {
    s().end()
    s().setGuess({ enabled: true, side: 'black' })
    s().home()
    s().end()
    expect(cur()).toBe(s().tree!.root)
  })
})

describe('guess score and hints', () => {
  it('counts first tries only: a miss, a side line or "Show the move" is not found', () => {
    s().setGuess({ enabled: true, side: 'black' })
    s().playMove('d7c7') // miss
    s().playMove('d7e7') // then right: still a miss for the score
    s().next() // Kg5
    s().playMove('e7f7') // first try
    expect(guessScore(s().guessLog)).toEqual({ found: 1, hinted: 0, asked: 2 })
    s().next() // g4
    s().skipGuess()
    expect(guessScore(s().guessLog)).toEqual({ found: 1, hinted: 0, asked: 3 })
  })

  it('a hint marks the piece, a second hint shows the move, and neither counts as found', () => {
    s().setGuess({ enabled: true, side: 'black' })
    s().showHint()
    expect(s().hint).toEqual({ nodeId: s().tree!.root.id, level: 1 })
    expect(cur()).toBe(s().tree!.root)
    s().playMove('d7e7')
    expect(s().hint).toBeNull()
    expect(guessScore(s().guessLog)).toEqual({ found: 0, hinted: 1, asked: 1 })
    s().next()
    s().showHint()
    s().showHint() // shows the move
    expect(cur().san).toBe('Kf7')
  })

  it('stepping back keeps the first result; restart clears the score', () => {
    s().setGuess({ enabled: true, side: 'black' })
    s().playMove('d7e7')
    s().prev()
    s().playMove('d7c7')
    expect(guessScore(s().guessLog)).toEqual({ found: 1, hinted: 0, asked: 1 })
    s().restart()
    expect(s().guessLog).toEqual({})
  })

  it('knows when the lesson is at its end', () => {
    expect(atLessonEnd(s())).toBe(false)
    s().end()
    expect(atLessonEnd(s())).toBe(true)
    s().setMode('explore')
    expect(atLessonEnd(s())).toBe(false)
  })
})

describe('intro', () => {
  it("hides the intro's text and ideas until it is read or a move is made", () => {
    expect(introHidden(s())).toBe(true)
    s().showIntro()
    expect(introHidden(s())).toBe(false)
    s().restart()
    expect(introHidden(s())).toBe(true)
    s().next()
    s().prev()
    expect(introHidden(s())).toBe(false)
  })
})

describe('restart', () => {
  it('goes back to the start and hides the text again, keeping the settings', () => {
    s().setGuess({ enabled: true, side: 'black' })
    s().playMove('d7e7')
    s().next()
    s().flip()
    expect(s().revealedMain).toBeGreaterThan(0)
    s().restart()
    expect(cur()).toBe(s().tree!.root)
    expect(s().revealedMain).toBe(0)
    expect(s().introShown).toBe(false)
    expect(s().guessFeedback).toBeNull()
    expect(s().guess).toEqual({ enabled: true, side: 'black' })
    expect(s().orientation).toBe('black')
    expect(awaitingGuess(s())).toBe(true)
  })
})

describe('auto-play replies in guess the move', () => {
  afterEach(() => s().setAutoplay({ reply: false }))

  it("plays the other side's book move after a guess and keeps the feedback", () => {
    s().setGuess({ enabled: true, side: 'black' })
    s().setAutoplay({ reply: true })
    s().playMove('d7c7') // in no line of the book: no reply
    expect(replyDue(s())).toBe(false)
    s().playMove('d7e7')
    expect(cur().san).toBe('Ke7')
    expect(replyDue(s())).toBe(true)
    s().playReply()
    expect(cur().san).toBe('Kg5')
    expect(s().guessFeedback?.kind).toBe('match')
    expect(replyDue(s())).toBe(false) // Black's turn: wait for the next guess
    expect(awaitingGuess(s())).toBe(true)
  })

  it('replies inside a side line opened by a guess', () => {
    s().next()
    s().setGuess({ enabled: true, side: 'white' })
    s().setAutoplay({ reply: true })
    s().playMove('h5g6') // 2. Kg6, a side line
    expect(replyDue(s())).toBe(true)
    s().playReply()
    expect(cur().san).toBe('Kf8')
  })

  it('replies after "Show the move" too', () => {
    s().setGuess({ enabled: true, side: 'black' })
    s().setAutoplay({ reply: true })
    s().skipGuess()
    expect(replyDue(s())).toBe(true)
  })

  it('does nothing when off, or when the user steps back', () => {
    s().setGuess({ enabled: true, side: 'black' })
    s().playMove('d7e7')
    expect(replyDue(s())).toBe(false)
    s().setAutoplay({ reply: true }) // turning it on answers the waiting reply
    expect(replyDue(s())).toBe(true)
    s().playReply()
    s().prev()
    expect(cur().san).toBe('Ke7')
    expect(replyDue(s())).toBe(false)
  })

  it('replies again after the lesson was read to the end and the user steps back', () => {
    s().end()
    s().setGuess({ enabled: true, side: 'black' })
    s().setAutoplay({ reply: true })
    s().home()
    s().playMove('d7e7')
    expect(replyDue(s())).toBe(true)
    s().playReply()
    expect(cur().san).toBe('Kg5')
    expect(awaitingGuess(s())).toBe(true)
  })

  it('stops a running play-through when guess mode turns on', () => {
    s().setAutoplay({ running: true })
    s().setGuess({ enabled: true })
    expect(s().autoplay.running).toBe(false)
  })
})

describe('a position without a book', () => {
  const position = (): Lesson => ({
    ...(fixture as Lesson),
    intro: [],
    root: { ...(fixture as Lesson).root, children: [], comment: [], preComment: [] },
  })

  it('opens in Explore and never switches to Study', () => {
    s().load(position())
    expect(s().mode).toBe('explore')
    s().setMode('study')
    expect(s().mode).toBe('explore')
    s().setMode('play')
    expect(s().mode).toBe('play')
  })

  it('a book lesson still opens in Study', () => {
    expect(s().mode).toBe('study')
  })
})

describe('your moves in Explore', () => {
  it('keeps every line you try and steps through them', () => {
    s().setMode('explore')
    s().playMove('d7c6') // 1...Kc6, not in the book
    s().playMove('h5g6') // 2. Kg6
    expect(cur().san).toBe('Kg6')
    s().home()
    s().next() // the book's 1...Ke7 comes first
    expect(cur().id).toBe('n1')
    s().playMove('h5h6') // a second line of yours
    expect(s().userMoves).toHaveLength(3)
    // Both lines are still in the tree.
    expect(s().tree!.root.children.map((c) => c.san)).toEqual(['Ke7', 'Kc6'])
    s().prev()
    expect(cur().id).toBe('n1')
  })

  it('plays an existing move instead of adding it twice', () => {
    s().setMode('explore')
    s().playMove('d7c6')
    s().home()
    s().playMove('d7c6')
    s().home()
    s().playMove('d7e7') // the book move
    expect(s().userMoves).toHaveLength(1)
    expect(cur().id).toBe('n1')
  })

  it('Study reads the book only and steps back to the book move', () => {
    s().setMode('explore')
    s().playMove('d7c6')
    s().setMode('study')
    expect(s().currentId).toBe(s().tree!.root.id)
    expect(s().tree!.root.children).toHaveLength(1)
    s().setMode('explore')
    expect(s().tree!.root.children).toHaveLength(2)
  })

  it('keeps a line tried in Study when switching to Explore', () => {
    s().playMove('d7c6') // Study: a temporary line
    expect(s().temp).not.toBeNull()
    s().setMode('explore')
    expect(s().temp).toBeNull()
    expect(cur().san).toBe('Kc6')
  })

  it('deletes a line and clears all your moves', () => {
    s().setMode('explore')
    s().playMove('d7c6')
    s().playMove('h5g6')
    s().deleteLine('u:1')
    expect(s().userMoves).toEqual([])
    expect(s().currentId).toBe(s().tree!.root.id)
    s().playMove('d7c6')
    s().clearUserMoves()
    expect(s().tree!.root.children).toHaveLength(1)
  })

  it('adds a played game as your line', () => {
    s().setMode('play')
    const end = s().addLine('n0', ['d7c6', 'h5g6', 'c6d6'])
    expect(end).toBe('u:3')
    expect(s().addLine('n0', ['a1a2'])).toBeNull()
  })
})

describe('defaults', () => {
  it('turns Auto-play replies on', () => {
    expect(useLesson.getInitialState().autoplay.reply).toBe(true)
  })
})

describe('retry mistakes', () => {
  /** Black's guesses: Ke7 missed, Kf7 hinted, the rest found or shown. */
  const playLesson = () => {
    s().setGuess({ enabled: true, side: 'black' })
    s().playMove('d7c7') // miss
    s().playMove('d7e7')
    s().next() // Kg5
    s().showHint()
    s().playMove('e7f7')
    s().end()
    while (!atLessonEnd(s())) {
      s().skipGuess()
      s().end()
    }
  }

  it('asks the missed and hinted moves again, in order, and counts right guesses', () => {
    playLesson()
    const tree = s().tree!
    const targets = retryTargets(tree, s().guessLog)
    expect(targets.slice(0, 2).map((id) => node(tree, id).san)).toEqual(['Ke7', 'Kf7'])
    const before = guessScore(s().guessLog)
    s().startRetry()
    expect(s().retry?.at).toBe(0)
    expect(cur()).toBe(tree.root)
    expect(awaitingGuess(s())).toBe(true)
    // The text is hidden again from the move to find on.
    expect(s().revealedMain).toBe(0)
    expect(atLessonEnd(s())).toBe(false)

    s().playMove('d7c7') // wrong: guess again
    expect(s().guessFeedback?.kind).toBe('miss')
    expect(cur()).toBe(tree.root)
    s().playMove('d7e7') // right
    expect(cur().san).toBe('Ke7')
    expect(s().retry?.solved).toBe(true)
    expect(guessScore(s().guessLog).found).toBe(before.found + 1)

    s().nextRetry()
    expect(s().retry?.at).toBe(1)
    expect(cur().san).toBe('Kg5')
    expect(awaitingGuess(s())).toBe(true)
    s().playMove('e7f7')
    expect(guessScore(s().guessLog).found).toBe(before.found + 2)

    for (let i = 2; i < targets.length; i++) {
      s().nextRetry()
      s().skipGuess() // "Show the move": no change to the score
      expect(s().retry?.solved).toBe(true)
    }
    s().nextRetry()
    expect(s().retry).toBeNull()
    expect(atLessonEnd(s())).toBe(true)
    expect(s().revealedMain).toBe(tree.mainLine.length - 1)
    expect(s().guess.side).toBe('black')
    expect(guessScore(s().guessLog).found).toBe(before.found + 2)
  })

  it('a hint in the retry counts as hinted, not found', () => {
    playLesson()
    s().startRetry()
    s().showHint()
    s().playMove('d7e7')
    expect(s().guessLog[cur().id]).toBe('hinted')
  })

  it('Stop goes back to the end of the lesson', () => {
    playLesson()
    s().startRetry()
    s().nextRetry()
    expect(cur().san).toBe('Kg5')
    s().stopRetry()
    expect(s().retry).toBeNull()
    expect(atLessonEnd(s())).toBe(true)
  })
})
