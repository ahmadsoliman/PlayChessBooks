// SPDX-License-Identifier: GPL-3.0-or-later
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import fixture from '../fixtures/bishop-vs-pawns.lesson.json'
import { node } from '../lib/tree'
import type { Lesson } from '../types/lesson'
import { awaitingGuess, currentFen, replyDue, useLesson } from './lessonStore'

const s = () => useLesson.getState()
const cur = () => node(s().tree!, s().currentId)

beforeEach(() => s().load(fixture as Lesson))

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
    expect(cur().san).toBe('Ke7')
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
    s().playMove('d7c7') // wrong guess
    expect(cur().san).toBe('Ke7')
    expect(s().guessFeedback).toMatchObject({ kind: 'miss', played: 'Kc7', book: 'Ke7' })
    expect(s().temp).toBeNull()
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
    expect(cur().san).toBe('Kg5')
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
    s().playMove('d7c7') // wrong guess, book move 1...Ke7
    expect(cur().san).toBe('Ke7')
    expect(replyDue(s())).toBe(true)
    s().playReply()
    expect(cur().san).toBe('Kg5')
    expect(s().guessFeedback?.kind).toBe('miss')
    expect(replyDue(s())).toBe(false) // Black's turn: wait for the next guess
    expect(awaitingGuess(s())).toBe(true)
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
