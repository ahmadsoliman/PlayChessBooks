// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it } from 'vitest'
import { menuHeight, openingPoint, placeMenu } from './placeMenu'

const area = { left: 0, top: 50, right: 400, bottom: 800 }
const menu = { width: 256, height: 260 }

describe('placeMenu', () => {
  it('opens below and to the right of the point', () =>
    expect(placeMenu({ x: 100, y: 200 }, menu, area)).toEqual({ left: 104, top: 204 }))

  it('opens to the left of a point near the right edge', () =>
    expect(placeMenu({ x: 390, y: 200 }, menu, area)).toEqual({ left: 130, top: 204 }))

  it('opens above a point near the bottom edge', () =>
    expect(placeMenu({ x: 100, y: 790 }, menu, area)).toEqual({ left: 104, top: 526 }))

  it('goes against the edge when neither side has room', () =>
    expect(placeMenu({ x: 200, y: 200 }, menu, area)).toEqual({ left: 140, top: 204 }))

  it('stays below the header and above the end for a point outside the area', () => {
    expect(placeMenu({ x: 100, y: 10 }, menu, area).top).toBe(54)
    expect(placeMenu({ x: 100, y: 900 }, menu, area).top).toBe(536)
  })

  it('lines a menu wider than the area up with its left edge', () =>
    expect(placeMenu({ x: 100, y: 200 }, menu, { ...area, right: 200 }).left).toBe(4))

  it('stays with its point when the page moved it off screen', () => {
    expect(placeMenu({ x: 100, y: 1200 }, menu, area, true)).toEqual({ left: 104, top: 936 })
    expect(placeMenu({ x: 100, y: -500 }, menu, area, true)).toEqual({ left: 104, top: -496 })
    expect(placeMenu({ x: 100, y: 790 }, menu, area, true)).toEqual({ left: 104, top: 526 })
  })
})

describe('menuHeight', () => {
  it('is the height of the area, with a least height', () => {
    expect(menuHeight(area)).toBe(742)
    expect(menuHeight({ ...area, bottom: 100 })).toBe(120)
  })
})

describe('openingPoint', () => {
  const border = { left: 40, top: -300, right: 360, bottom: 600 }
  it('is the click', () =>
    expect(openingPoint({ clientX: 90, clientY: 500, keyboard: false }, border, area)).toEqual({
      x: 90,
      y: 500,
    }))

  it('is the top left of what is on screen of the border, from the keyboard', () => {
    expect(openingPoint({ clientX: 0, clientY: 0, keyboard: true }, border, area)).toEqual({
      x: 48,
      y: 50,
    })
    expect(
      openingPoint({ clientX: 0, clientY: 0, keyboard: true }, { ...border, top: 300 }, area),
    ).toEqual({ x: 48, y: 308 })
  })

  it('is the border too when a screen reader clicks a middle that is off screen', () =>
    expect(openingPoint({ clientX: 200, clientY: 1500, keyboard: false }, border, area)).toEqual({
      x: 48,
      y: 50,
    }))
})
