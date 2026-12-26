// SPDX-License-Identifier: GPL-3.0-or-later
// The author's introduction: what the book prints between the diagram and the first move of
// the game. Its text is lesson.intro, the side lines marked beforeMain, and the text that
// leads into the first move.
import type { Lesson, MoveNode, TextBlock } from '../types/lesson'

/** Side lines from the start position printed before the first main-line move. */
export function introLines(root: MoveNode): MoveNode[] {
  return root.children.slice(1).filter((n) => n.beforeMain)
}

/** The text right before the first main-line move, after the introduction's side lines. */
export function leadIn(root: MoveNode): TextBlock[] {
  return introLines(root).length ? root.children[0].preComment : []
}

export function hasIntro(lesson: Lesson): boolean {
  return lesson.intro.length > 0 || introLines(lesson.root).length > 0
}

/** The introduction's text without its side lines' later comments, for the coach. */
export function introText(lesson: Lesson): TextBlock[] {
  return [
    ...lesson.intro,
    ...introLines(lesson.root).flatMap((n) => [...n.preComment, ...n.comment]),
    ...leadIn(lesson.root),
  ]
}

/**
 * Lessons read before beforeMain existed: work it out from where each move is printed on the
 * page. Lessons without the page's text stay as they are.
 */
export function markIntroLines(lesson: Lesson): Lesson {
  const { root, reading } = lesson
  const [main, ...alts] = root.children
  if (!reading || !alts.length || root.children.some((n) => n.beforeMain !== undefined))
    return lesson
  const at = new Map(reading.moves.map((m) => [m.nodeId, m.span]))
  const order = (id: string) => {
    const s = at.get(id)
    return s ? [s.paragraph, s.run, s.start] : null
  }
  const first = order(main.id)
  const before = (id: string) => {
    const o = order(id)
    if (!o || !first) return false
    const i = o.findIndex((v, k) => v !== first[k])
    return i >= 0 && o[i] < first[i]
  }
  if (!alts.some((n) => before(n.id))) return lesson
  return {
    ...lesson,
    root: {
      ...root,
      children: [main, ...alts.map((n) => ({ ...n, beforeMain: before(n.id) }))],
    },
  }
}
