// SPDX-License-Identifier: GPL-3.0-or-later
import { beforeEach, describe, expect, it } from 'vitest'
import { repo } from './repo'
import {
  countFinished,
  forgetProgress,
  loadProgress,
  markFinished,
  markNotDone,
  markStarted,
} from './progress'
import { moveSoundKind } from './sound'

beforeEach(async () => {
  await repo().deleteSetting('progress')
})

describe('lesson progress', () => {
  it('goes from started to finished and keeps the best score', async () => {
    await markStarted('a')
    expect((await loadProgress()).a.status).toBe('started')
    await markFinished('a', { found: 3, asked: 5 })
    await markStarted('a') // a finished lesson stays finished
    await markFinished('a', { found: 2, asked: 5 })
    const p = (await loadProgress()).a
    expect(p.status).toBe('finished')
    expect(p.best).toEqual({ found: 3, asked: 5 })
    expect(p.last).toEqual({ found: 2, asked: 5 })
  })

  it('counts finished lessons and forgets deleted ones', async () => {
    await markFinished('a', null)
    await markStarted('b')
    const map = await loadProgress()
    expect(map.a.best).toBeUndefined()
    expect(countFinished(map, ['a', 'b', 'c'])).toBe(1)
    await forgetProgress('a')
    expect((await loadProgress()).a).toBeUndefined()
  })
})

describe('marking a lesson done by hand', () => {
  it('keeps the scores, both ways', async () => {
    await markFinished('a', { found: 3, asked: 5 })
    await markNotDone('a')
    expect((await loadProgress()).a).toMatchObject({
      status: 'started',
      best: { found: 3, asked: 5 },
    })
    await markFinished('a', null)
    expect((await loadProgress()).a).toMatchObject({
      status: 'finished',
      best: { found: 3, asked: 5 },
    })
  })

  it('leaves a lesson that is not done alone', async () => {
    await markNotDone('a')
    expect((await loadProgress()).a).toBeUndefined()
  })
})

describe('move sounds', () => {
  it('a position with fewer pieces is a capture', () => {
    expect(moveSoundKind('8/8/8/3p4/4P3/8/8/K6k w - - 0 1', '8/8/8/3P4/8/8/8/K6k b - - 0 1')).toBe(
      'capture',
    )
    expect(moveSoundKind('8/8/8/8/4P3/8/8/K6k w - - 0 1', '8/8/8/4P3/8/8/8/K6k b - - 0 1')).toBe(
      'move',
    )
  })
})
