// SPDX-License-Identifier: GPL-3.0-or-later
import { create } from 'zustand'
import {
  anchorIndex,
  indexTree,
  lastSplit,
  mainLineSplit,
  nextAlternative,
  node,
  parentOf,
  type TreeIndex,
} from '../lib/tree'
import { playUci, turnOf, type Color, type PlayedMove } from '../lib/position'
import { isPositionOnly } from '../lib/positionOnly'
import type { Lesson, MoveNode } from '../types/lesson'

export type Mode = 'study' | 'play' | 'explore'

/** Moves played off the book, starting from a book position. Not saved. */
export interface TempLine {
  baseId: string
  moves: PlayedMove[]
}

export interface GuessFeedback {
  kind: 'match' | 'alternative' | 'miss'
  played: string
  book: string
  nodeId: string
}

/** A move or square the user tapped in the author's text, drawn on the board. */
export type RefHighlight =
  { kind: 'arrow'; from: string; to: string } | { kind: 'square'; square: string }

export interface LessonState {
  lesson: Lesson | null
  tree: TreeIndex | null
  currentId: string
  mode: Mode
  orientation: Color
  /** Index into tree.mainLine of the furthest book block the user has reached. */
  revealedMain: number
  introShown: boolean
  revealAll: boolean
  temp: TempLine | null
  guess: { enabled: boolean; side: Color }
  guessFeedback: GuessFeedback | null
  /**
   * running: step through the line. reply: with Guess the move on, play the book's reply for
   * the other side after each guess (the toolbar shows this toggle instead of Auto-play).
   */
  autoplay: { running: boolean; delayMs: number; reply: boolean }
  /** The node after which the book's reply is due (set by a guess or "Show the move"). */
  replyAfter: string | null
  refHighlight: RefHighlight | null
  /** Draw the author's ideas (arrows and squares from the comments) on the board. */
  showIdeas: boolean

  load: (lesson: Lesson, nodeId?: string) => void
  goTo: (id: string) => void
  next: () => void
  prev: () => void
  backToSplit: () => void
  backToMainLine: () => void
  enterVariation: () => void
  nextAlt: () => void
  home: () => void
  /** Back to the start with the author's text hidden again; settings are kept. */
  restart: () => void
  end: () => void
  flip: () => void
  setMode: (mode: Mode) => void
  showIntro: () => void
  setRevealAll: (v: boolean) => void
  playMove: (uci: string) => void
  clearTemp: () => void
  setGuess: (g: Partial<LessonState['guess']>) => void
  skipGuess: () => void
  setAutoplay: (a: Partial<LessonState['autoplay']>) => void
  /** Play the book's reply after a guess, keeping the guess feedback on screen. */
  playReply: () => void
  setRefHighlight: (h: RefHighlight | null) => void
  setShowIdeas: (v: boolean) => void
}

const initial = {
  lesson: null,
  tree: null,
  currentId: '',
  mode: 'study' as Mode,
  orientation: 'white' as Color,
  revealedMain: 0,
  introShown: false,
  revealAll: false,
  temp: null,
  guess: { enabled: false, side: 'white' as Color },
  guessFeedback: null,
  autoplay: { running: false, delayMs: 1500, reply: false },
  replyAfter: null as string | null,
  refHighlight: null,
  showIdeas: true,
}

export const useLesson = create<LessonState>()((set, get) => {
  /** Move to a book node: clears off-book moves and reveals the text up to it. */
  const goTo = (id: string) => {
    const { tree, revealedMain } = get()
    if (!tree || !tree.byId.has(id)) return
    set({
      currentId: id,
      replyAfter: null,
      temp: null,
      refHighlight: null,
      revealedMain: Math.max(revealedMain, anchorIndex(tree, id)),
    })
  }

  return {
    ...initial,

    load: (lesson, nodeId) => {
      const tree = indexTree(lesson)
      set({
        ...initial,
        lesson,
        tree,
        // Nothing to study when no moves were read: open the position and its text.
        mode: isPositionOnly(lesson) || !lesson.root.children.length ? 'explore' : 'study',
        currentId: lesson.root.id,
        guess: { enabled: false, side: turnOf(lesson.startFen) },
        // The reply toggle is a preference: keep it across lessons.
        autoplay: { ...initial.autoplay, reply: get().autoplay.reply },
      })
      if (nodeId) goTo(nodeId)
    },

    goTo: (id) => {
      set({ guessFeedback: null })
      goTo(id)
    },

    next: () => {
      const s = get()
      if (!s.tree || s.temp) return
      if (awaitingGuess(s)) return
      const child = node(s.tree, s.currentId).children[0]
      if (child) {
        set({ guessFeedback: null })
        goTo(child.id)
      }
    },

    prev: () => {
      const s = get()
      if (!s.tree) return
      set({ guessFeedback: null })
      if (s.temp) {
        const moves = s.temp.moves.slice(0, -1)
        set({ temp: moves.length ? { ...s.temp, moves } : null })
        return
      }
      const p = parentOf(s.tree, s.currentId)
      if (p) goTo(p.id)
    },

    backToSplit: () => {
      const s = get()
      if (!s.tree) return
      if (s.temp) return goTo(s.temp.baseId)
      const split = lastSplit(s.tree, s.currentId)
      if (split) goTo(split.id)
    },

    backToMainLine: () => {
      const s = get()
      if (!s.tree) return
      const split = mainLineSplit(s.tree, s.temp?.baseId ?? s.currentId)
      if (split) goTo(split.id)
      else if (s.temp) goTo(s.temp.baseId)
    },

    enterVariation: () => {
      const s = get()
      if (!s.tree || s.temp) return
      const alt = node(s.tree, s.currentId).children[1]
      if (alt) goTo(alt.id)
    },

    nextAlt: () => {
      const s = get()
      if (!s.tree) return
      const alt = nextAlternative(s.tree, s.currentId)
      if (alt) goTo(alt.id)
    },

    home: () => {
      const { tree } = get()
      if (tree) goTo(tree.root.id)
    },

    restart: () => {
      const { tree, autoplay } = get()
      if (!tree) return
      set({
        currentId: tree.root.id,
        revealedMain: 0,
        introShown: false,
        temp: null,
        guessFeedback: null,
        replyAfter: null,
        refHighlight: null,
        autoplay: { ...autoplay, running: false },
      })
    },

    end: () => {
      const s = get()
      if (!s.tree) return
      let n = node(s.tree, s.currentId)
      while (n.children[0] && !awaitingGuess({ ...s, currentId: n.id })) n = n.children[0]
      goTo(n.id)
    },

    flip: () => set((s) => ({ orientation: s.orientation === 'white' ? 'black' : 'white' })),
    setMode: (mode) => {
      // A position with no book has nothing to study: Explore stands in for it.
      const lesson = get().lesson
      if (mode === 'study' && lesson && isPositionOnly(lesson)) mode = 'explore'
      set({ mode, autoplay: { ...get().autoplay, running: false } })
    },
    showIntro: () => set({ introShown: true }),
    setRevealAll: (revealAll) => set({ revealAll, introShown: get().introShown || revealAll }),

    playMove: (uci) => {
      const s = get()
      if (!s.tree) return
      const fen = currentFen(s)
      const played = playUci(fen, uci)
      if (!played) return
      if (s.temp) {
        set({ temp: { ...s.temp, moves: [...s.temp.moves, played] } })
        return
      }
      const cur = node(s.tree, s.currentId)
      const book = cur.children.find((c) => c.uci === played.uci)
      if (awaitingGuess(s)) {
        const main = cur.children[0]
        set({
          guessFeedback: {
            kind: book === main ? 'match' : book ? 'alternative' : 'miss',
            played: played.san,
            book: main.san,
            nodeId: main.id,
          },
        })
        goTo(main.id)
        set({ replyAfter: main.id })
        return
      }
      if (book) {
        set({ guessFeedback: null })
        goTo(book.id)
      } else {
        set({ temp: { baseId: cur.id, moves: [played] }, guessFeedback: null })
      }
    },

    clearTemp: () => {
      const s = get()
      if (s.temp) goTo(s.temp.baseId)
    },

    setGuess: (g) =>
      set((s) => {
        const guess = { ...s.guess, ...g }
        // Guess mode swaps Auto-play for the reply toggle, so stop a running play-through.
        const autoplay = guess.enabled ? { ...s.autoplay, running: false } : s.autoplay
        return { guess, autoplay, guessFeedback: null }
      }),

    skipGuess: () => {
      const s = get()
      if (!s.tree) return
      const main = node(s.tree, s.currentId).children[0]
      if (main) {
        goTo(main.id)
        set({ replyAfter: main.id })
      }
    },

    setAutoplay: (a) =>
      set((s) => ({
        autoplay: { ...s.autoplay, ...a },
        // Turning the reply on answers a move that is already waiting.
        replyAfter: a.reply && !s.autoplay.reply ? s.currentId : s.replyAfter,
      })),

    playReply: () => {
      const s = get()
      if (!replyDue(s)) return
      const { guessFeedback } = s
      goTo(node(s.tree!, s.currentId).children[0].id)
      set({ guessFeedback })
    },

    setRefHighlight: (refHighlight) => set({ refHighlight }),
    setShowIdeas: (showIdeas) => set({ showIdeas }),
  }
})

/** FEN of the position on the board (book node or end of the off-book line). */
export function currentFen(s: Pick<LessonState, 'tree' | 'currentId' | 'temp'>): string {
  if (s.temp?.moves.length) return s.temp.moves[s.temp.moves.length - 1].fen
  return s.tree ? node(s.tree, s.currentId).fenAfter : ''
}

/** The side that played the node's move. */
export function moverOf(n: MoveNode): Color {
  return turnOf(n.fenAfter) === 'white' ? 'black' : 'white'
}

/**
 * Guess the move: the next book move is a main-line move of the user's side, so the board
 * waits for the user's guess. This holds for moves already seen too: stepping back after the
 * end of the lesson asks for the moves again.
 */
export function awaitingGuess(
  s: Pick<LessonState, 'tree' | 'currentId' | 'temp' | 'guess' | 'mode' | 'revealAll'>,
): boolean {
  if (!s.tree || !s.guess.enabled || s.mode !== 'study' || s.temp || s.revealAll) return false
  const main = node(s.tree, s.currentId).children[0]
  if (!main || !main.isMainLine) return false
  return moverOf(main) === s.guess.side
}

/**
 * Guess the move with the reply toggle on: the user has just guessed (or been shown) a move,
 * and the next book move is the other side's main-line reply.
 */
export function replyDue(
  s: Pick<
    LessonState,
    'tree' | 'currentId' | 'temp' | 'guess' | 'mode' | 'autoplay' | 'replyAfter'
  >,
): boolean {
  if (!s.tree || !s.guess.enabled || !s.autoplay.reply || s.mode !== 'study' || s.temp) {
    return false
  }
  if (s.replyAfter !== s.currentId) return false
  const next = node(s.tree, s.currentId).children[0]
  return !!next && next.isMainLine && moverOf(next) !== s.guess.side
}
