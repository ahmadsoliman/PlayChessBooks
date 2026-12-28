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
import { OPENINGS } from './openings'
import { QUIZ, quizResult } from './quiz'

const ORDER = BOOKS.map((b) => b.slug)

describe('famous games', () => {
  it.each(GAMES.map((g) => [g.slug, g] as const))('%s is legal and its notes fit', (_, game) => {
    const chess = new Chess()
    const moves = game.moves.split(' ')
    for (const san of moves) chess.move(san)
    expect(chess.isCheckmate()).toBe(true)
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
    expect(quizResult([0], ORDER)).toBe('logical-chess-move-by-move')
  })

  it('every result is reachable from some answers', () => {
    const seen = new Set<string>()
    const walk = (answers: number[]) => {
      if (answers.length === QUIZ.length) return void seen.add(quizResult(answers, ORDER))
      QUIZ[answers.length].options.forEach((_, i) => walk([...answers, i]))
    }
    walk([])
    expect([...seen].sort()).toEqual([...ORDER].sort())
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
