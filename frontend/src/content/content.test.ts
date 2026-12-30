// SPDX-License-Identifier: GPL-3.0-or-later
import { Chess } from 'chess.js'
import { describe, expect, it } from 'vitest'
import { LANDING_GAMES, LANDING_LISTS } from '../components/landing/contentLinks'
import { parseRoute } from '../lib/router'
import { isMemoryLesson, isPublicLesson } from '../lib/unsaved'
import { BOOK_LISTS, BOOKS, bookBySlug, listBySlug } from './books'
import { gameFens, gameLesson, gameLessonById } from './gameLesson'
import { GAMES, gameBySlug } from './games'
import { allContentMeta } from './meta'
import { OPENINGS, openingBySlug } from './openings'
import {
  QUIZ,
  QUIZ_ALSO,
  QUIZ_ANGLE,
  decodeAnswers,
  encodeAnswers,
  quizRanking,
  quizReasons,
  quizResult,
} from './quiz'

const ORDER = BOOKS.map((b) => b.slug)

describe('famous games', () => {
  it.each(GAMES.map((g) => [g.slug, g] as const))('%s is legal and its notes fit', (_, game) => {
    const chess = new Chess()
    const moves = game.moves.split(' ')
    for (const san of moves) chess.move(san)
    // A game that ended by resignation or on time is still going on the board, and says so.
    if (game.endedBy) expect(chess.isGameOver()).toBe(false)
    else expect(chess.isCheckmate()).toBe(true)
    expect(openingBySlug(game.opening), game.slug).not.toBeNull()
    for (const ply of Object.keys(game.notes).map(Number)) {
      expect(ply).toBeGreaterThanOrEqual(1)
      expect(ply).toBeLessThanOrEqual(moves.length)
    }
    expect(game.keyPly).toBeLessThanOrEqual(moves.length)
    expect(gameFens(game)).toHaveLength(moves.length + 1)
  })

  it('turns a game into a lesson that opens by id', () => {
    const game = GAMES[0]
    const lesson = gameLesson(game)
    expect(lesson.id).toBe(`game-${game.slug}`)
    expect(gameLessonById(lesson.id)?.title).toBe(lesson.title)
    expect(gameLessonById('game-nope')).toBeNull()
  })
})

describe('openings, books and lists', () => {
  it('point at games and books that exist', () => {
    for (const o of OPENINGS) {
      expect(gameBySlug(o.game)).not.toBeNull()
      const chess = new Chess()
      for (const san of o.moves.split(' ')) chess.move(san)
    }
    for (const b of BOOKS) expect(gameBySlug(b.game)).not.toBeNull()
    for (const o of OPENINGS)
      for (const { slug } of o.books ?? []) expect(bookBySlug(slug)).not.toBeNull()
    // Every opening shows a game, and every game names an opening that names it back.
    for (const o of OPENINGS) expect(gameBySlug(o.game)?.opening, o.slug).toBe(o.slug)
    for (const l of BOOK_LISTS) for (const s of l.books) expect(bookBySlug(s)).not.toBeNull()
  })

  it('has one page meta per path, each with a short title and a description', () => {
    const pages = allContentMeta()
    expect(new Set(pages.map((p) => p.path)).size).toBe(pages.length)
    for (const p of pages) {
      expect(p.title.length).toBeLessThanOrEqual(70)
      expect(p.description.length).toBeGreaterThan(40)
    }
  })
})

describe('quiz', () => {
  it('only gives points to real books', () => {
    for (const q of QUIZ)
      for (const o of q.options)
        for (const slug of Object.keys(o.points)) expect(ORDER).toContain(slug)
  })

  it('picks the book with the most points, ties going to the first listed', () => {
    expect(quizResult([], ORDER)).toBe(ORDER[0])
    // A beginner who misses tactics and likes to solve positions.
    expect(quizResult([0, 0, 0, 0, 0, 0], ORDER)).toBe('bobby-fischer-teaches-chess')
    expect(quizReasons([0, 0, 0, 0, 0, 0], 'bobby-fischer-teaches-chess')).toEqual([
      'I miss tactics, or get mated',
      'Solving positions myself',
      'I know the rules but still lose pieces to simple tricks',
    ])
  })

  it('only suggests books for the level given', () => {
    const level = QUIZ.findIndex((q) => q.id === 'level')
    QUIZ[level].options.forEach((o, i) => {
      const answers = QUIZ.map(() => 0)
      answers[level] = i
      for (const { slug } of quizRanking(answers))
        if (o.level) expect(bookBySlug(slug)!.levels, slug).toContain(o.level)
    })
  })

  it('every book can win, and none wins too often', () => {
    const wins = new Map<string, number>()
    let paths = 0
    const walk = (answers: number[]) => {
      if (answers.length === QUIZ.length) {
        const top = quizResult(answers, ORDER)
        wins.set(top, (wins.get(top) ?? 0) + 1)
        return void paths++
      }
      QUIZ[answers.length].options.forEach((_, i) => walk([...answers, i]))
    }
    walk([])
    expect([...wins.keys()].sort()).toEqual([...ORDER].sort())
    for (const [slug, n] of wins) expect(n / paths, slug).toBeLessThan(0.2)
  })

  it('reads answers back from an address only when they fit the questions', () => {
    const answers = QUIZ.map((q) => q.options.length - 1)
    expect(decodeAnswers(encodeAnswers(answers))).toEqual(answers)
    expect(decodeAnswers(null)).toBeNull()
    expect(decodeAnswers('12')).toBeNull()
    expect(decodeAnswers('9'.repeat(QUIZ.length))).toBeNull()
  })

  it('describes every book for its result page', () => {
    for (const slug of ORDER) {
      expect(QUIZ_ANGLE[slug], slug).toBeTruthy()
      expect(
        QUIZ_ALSO[slug].every((s) => s !== slug && bookBySlug(s)),
        slug,
      ).toBe(true)
      expect(bookBySlug(slug)!.notFor.length, slug).toBeGreaterThan(40)
    }
  })
})

describe('content routes', () => {
  it('parses the public content pages', () => {
    expect(parseRoute('/games')).toEqual({ name: 'games' })
    expect(parseRoute('/games/opera-game')).toEqual({ name: 'game', slug: 'opera-game' })
    expect(parseRoute('/games/opera-game/play')).toEqual({ name: 'gamePlay', slug: 'opera-game' })
    expect(parseRoute('/openings/caro-kann')).toEqual({ name: 'opening', slug: 'caro-kann' })
    expect(parseRoute('/chess-books/my-system')).toEqual({ name: 'chessBook', slug: 'my-system' })
    expect(parseRoute('/best-chess-books/beginners')).toEqual({
      name: 'bestBooks',
      slug: 'beginners',
    })
    expect(parseRoute('/quiz/my-system')).toEqual({ name: 'quizResult', slug: 'my-system' })
  })

  it('keeps game lessons in memory and open to everyone', () => {
    expect(isMemoryLesson('game-opera-game')).toBe(true)
    expect(isPublicLesson('game-opera-game')).toBe(true)
    expect(isPublicLesson('abc123')).toBe(false)
  })
})

describe('links to games', () => {
  it('book and opening pages, and quiz results, link to games that exist', () => {
    for (const { slug, game } of [...BOOKS, ...OPENINGS])
      expect(gameBySlug(game), slug).not.toBeNull()
  })
})

describe('landing page links', () => {
  it('name games and lists that exist', () => {
    for (const [slug, name, year] of LANDING_GAMES)
      expect(gameBySlug(slug)).toMatchObject({ name, year })
    for (const [slug] of LANDING_LISTS) expect(listBySlug(slug)).not.toBeNull()
  })
})
