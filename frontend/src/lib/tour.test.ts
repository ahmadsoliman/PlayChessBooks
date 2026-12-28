// SPDX-License-Identifier: GPL-3.0-or-later
import { afterEach, describe, expect, it, vi } from 'vitest'
import { TIPS, TOURS, type Look } from '../content/tours'
import type { Area } from './placeMenu'
import { localRepo } from './localRepo'
import { repo, setRepo } from './repo'
import { markTourSeen, placeCard, tourSeen } from './tour'

afterEach(() => {
  setRepo(localRepo)
  localStorage.clear()
  vi.restoreAllMocks()
})

describe('what remembers a tour', () => {
  it('is new until it was skipped or finished, then seen in the browser and the account', async () => {
    expect(await tourSeen('a', true)).toBe(false)
    await markTourSeen('a', true)
    expect(await tourSeen('a', true)).toBe(true)
    expect(localStorage.getItem('pcb-tour:a')).toBe('1')
    expect(await repo().getSetting('tour:a')).toBe(true)
  })

  it('counts on another device with the same account, which then remembers it itself', async () => {
    await repo().putSettings([{ key: 'tour:b', value: true }])
    expect(await tourSeen('b', true)).toBe(true)
    expect(localStorage.getItem('pcb-tour:b')).toBe('1')
  })

  it('is kept in the browser alone when signed out', async () => {
    setRepo(null)
    expect(await tourSeen('c', false)).toBe(false)
    await markTourSeen('c', false)
    expect(await tourSeen('c', false)).toBe(true)
  })

  it('is kept until the page closes when the browser stores nothing', async () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('blocked')
    })
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('blocked')
    })
    await markTourSeen('d', false)
    expect(await tourSeen('d', false)).toBe(true)
  })
})

describe('where the card goes', () => {
  const card = { width: 350, height: 200 }
  const desktop = { width: 1280, height: 800 }
  const phone = { width: 390, height: 800 }
  const area = (left: number, top: number, right: number, bottom: number): Area => ({
    left,
    top,
    right,
    bottom,
  })
  const covers = (p: { left: number; top: number }, a: Area) =>
    p.left < a.right &&
    p.left + card.width > a.left &&
    p.top < a.bottom &&
    p.top + card.height > a.top

  it('is in the middle when nothing is lit', () => {
    expect(placeCard([], card, desktop)).toEqual({ left: 465, top: 300 })
  })

  it('is on screen and beside what is lit, in every corner', () => {
    for (const a of [
      area(0, 0, 60, 40),
      area(1220, 0, 1280, 40),
      area(0, 760, 60, 800),
      area(1220, 760, 1280, 800),
      area(800, 60, 1270, 790), // the text beside the board
    ]) {
      const p = placeCard([a], card, desktop)
      expect(covers(p, a)).toBe(false)
      expect(p.left).toBeGreaterThanOrEqual(12)
      expect(p.top).toBeGreaterThanOrEqual(12)
      expect(p.left + card.width).toBeLessThanOrEqual(1268)
      expect(p.top + card.height).toBeLessThanOrEqual(788)
    }
  })

  it('finds the room between two lit things: the board and the guess bar on a phone', () => {
    const board = area(20, 100, 370, 440)
    const guess = area(0, 700, 390, 800)
    const p = placeCard([board, guess], card, phone)
    expect(covers(p, board) || covers(p, guess)).toBe(false)
  })

  it('covers as little as it can when there is no room', () => {
    // A border as large as the screen, and its open menu: the card leaves the menu alone.
    const border = area(0, 100, 390, 800)
    const menu = area(40, 150, 300, 480)
    expect(covers(placeCard([border, menu], card, phone), menu)).toBe(false)
  })

  it('looks for room on the other side first when the app reads from right to left', () => {
    const tall = area(500, 10, 780, 790)
    expect(placeCard([tall], card, desktop).left).toBe(792)
    expect(placeCard([tall], card, desktop, true).left).toBe(138)
  })
})

describe('the tours', () => {
  const looks: Look[] = [
    { touch: true, sees: () => false },
    { touch: false, sees: () => true },
  ]
  it.each(Object.entries(TOURS))('%s is short, and every step says something', (id, steps) => {
    expect(steps.length).toBeLessThanOrEqual(6)
    expect(new Set(steps.map((s) => s.id)).size).toBe(steps.length)
    for (const s of steps)
      for (const look of looks) {
        const text = typeof s.text === 'string' ? s.text : s.text(look)
        expect(text.length).toBeGreaterThan(40)
        expect(text.length).toBeLessThan(230)
      }
    expect(TIPS[id as keyof typeof TIPS].length).toBeGreaterThan(0)
  })
})
