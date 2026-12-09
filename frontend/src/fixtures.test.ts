// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it } from 'vitest'
import fixture from './fixtures/bishop-vs-pawns.lesson.json'
import type { Lesson } from './types/lesson'

describe('fixture', () => {
  it('matches the generated Lesson type at runtime', () => {
    const lesson = fixture as Lesson
    expect(lesson.schemaVersion).toBe(1)
    expect(lesson.root.children[0].san).toBe('Ke7')
  })
})
