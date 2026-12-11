// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it } from 'vitest'
import fixture from '../fixtures/bishop-vs-pawns.lesson.json'
import type { Lesson, MoveNode } from '../types/lesson'
import { decodeShare, encodeShare, SHARED_ID } from './share'

const lesson = fixture as Lesson

const shape = (n: MoveNode): unknown => [n.uci, n.san, n.nags, n.isMainLine, n.children.map(shape)]

const allText = (n: MoveNode): number =>
  n.comment.length +
  n.preComment.length +
  n.annotations.length +
  n.children.reduce((a, c) => a + allText(c), 0)

describe('share links', () => {
  it('carry the moves, variations and symbols', async () => {
    const got = await decodeShare(await encodeShare(lesson))
    expect(got).not.toBeNull()
    expect(got!.id).toBe(SHARED_ID)
    expect(got!.startFen).toBe(lesson.startFen)
    expect(got!.title).toBe(lesson.title)
    expect(shape(got!.root)).toEqual(shape(lesson.root))
  })

  it("leave out the author's text", async () => {
    expect(allText(lesson.root) + lesson.intro.length).toBeGreaterThan(0)
    const got = (await decodeShare(await encodeShare(lesson)))!
    expect(got.intro).toEqual([])
    expect(allText(got.root)).toBe(0)
  })

  it('stay well under URL length limits', async () => {
    expect((await encodeShare(lesson)).length).toBeLessThan(1000)
  })

  it('refuse broken links', async () => {
    expect(await decodeShare('not-a-share-link')).toBeNull()
    expect(await decodeShare('')).toBeNull()
  })
})
