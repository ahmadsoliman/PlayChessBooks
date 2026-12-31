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
  variationStarts,
  type TreeIndex,
} from '../lib/tree'
import { playUci, turnOf, type Color, type PlayedMove } from '../lib/position'
import {
  deleteFrom,
  graftMoves,
  isUserNode,
  newUserMoveId,
  type UserMove,
} from '../lib/exploreTree'
import { hasIntro, markIntroLines } from '../lib/intro'
import { isPositionOnly } from '../lib/positionOnly'
import {
  saveSideLinesHidden,
  shownChildren,
  sideLinesHidden,
  sideLineShown,
} from '../lib/sideLines'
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
  /** Retry mistakes: the missed guess is a side line in the book (it isn't opened there). */
  sideLine?: boolean
}

/**
 * Retry mistakes, from the end of the lesson: the board goes to each main-line move that
 * wasn't found on the first try, in order, and waits for the guess again. A right guess counts
 * in the lesson's score; after the last one the board goes back to the end of the lesson.
 */
export interface RetryState {
  /** The moves to find, in main-line order. */
  targets: string[]
  /** Index into targets of the move asked now. */
  at: number
  /** The current move was found (or shown): the board moves on to the next one. */
  solved: boolean
  /** A hint was used for the current move. */
  hinted: boolean
  /** Guess the move settings before the retry, restored when it ends. */
  guess: { enabled: boolean; side: Color }
  revealedMain: number
}

/** How a guess went, by the main-line move to find: first try, after a hint, or not found. */
export type GuessResult = 'found' | 'hinted' | 'missed'

/**
 * Fixing the lesson's moves: replace a misread move, or add a move the reader couldn't play
 * after `parentId` (`note` is the reading note it answers).
 */
export type MoveEdit =
  { kind: 'replace'; nodeId: string } | { kind: 'add'; parentId: string; note?: number }

/** A move or square the user tapped in the author's text, drawn on the board. */
export type RefHighlight =
  { kind: 'arrow'; from: string; to: string } | { kind: 'square'; square: string }

export interface LessonState {
  lesson: Lesson | null
  /**
   * The tree on the board: the book's tree in Study, the book's tree with your moves in
   * Explore and Play (PRD §25.4).
   */
  tree: TreeIndex | null
  /** The book's tree alone. */
  bookTree: TreeIndex | null
  /** Moves you played in Explore, kept across lines (and saved for saved lessons). */
  userMoves: UserMove[]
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
  /** Counts guesses that are in no line of the book, so the board can take the move back. */
  guessMisses: number
  /** The first result of each guess this time through, by the move to find. */
  guessLog: Record<string, GuessResult>
  /** Guess the move hint: level 1 marks the piece to move (level 2 shows the move). */
  hint: { nodeId: string; level: 1 } | null
  /**
   * First moves of side lines opened before the main move they stand beside was revealed
   * (a guess that matched a side line). Their text shows while the main move stays hidden.
   */
  seenAlternatives: string[]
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
  /** Leave the author's side lines out (lib/sideLines.ts); kept across lessons and visits. */
  hideSideLines: boolean
  /** Fixing a move: the board shows the position before it and takes the right move. */
  edit: MoveEdit | null
  retry: RetryState | null
  /** Rounds of Retry mistakes played to their last move since the app opened (the study
   * record counts them, lib/study.ts). */
  retryRounds: number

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
  /** First press marks the piece to move; second press shows the move. */
  showHint: () => void
  setAutoplay: (a: Partial<LessonState['autoplay']>) => void
  /** Play the book's reply after a guess, keeping the guess feedback on screen. */
  playReply: () => void
  setRefHighlight: (h: RefHighlight | null) => void
  setShowIdeas: (v: boolean) => void
  /** Hiding them takes the board from a side line back to the main move beside it. */
  setHideSideLines: (v: boolean) => void
  startEdit: (edit: MoveEdit) => void
  cancelEdit: () => void
  /** The lesson with fixed moves: rebuild the board's tree and go to `nodeId`. */
  replaceLesson: (lesson: Lesson, nodeId: string) => void
  /** Retry mistakes: go to the first move that wasn't found on the first try. */
  startRetry: () => void
  /** Retry mistakes: on to the next move to find, or back to the end of the lesson. */
  nextRetry: () => void
  /** Retry mistakes: stop and go back to the end of the lesson. */
  stopRetry: () => void
  /** Replace your moves (e.g. with the saved ones when the lesson opens). */
  setUserMoves: (moves: UserMove[]) => void
  /** Remove your move `id` and every move after it; the board goes to the move before it. */
  deleteLine: (id: string) => void
  clearUserMoves: () => void
  /** Add moves as your line from node `baseId` (reusing moves already there); returns its end. */
  addLine: (baseId: string, ucis: string[]) => string | null
}

const initial = {
  lesson: null,
  tree: null,
  bookTree: null,
  userMoves: [] as UserMove[],
  currentId: '',
  mode: 'study' as Mode,
  orientation: 'white' as Color,
  revealedMain: 0,
  introShown: false,
  revealAll: false,
  temp: null,
  guess: { enabled: true, side: 'white' as Color },
  guessFeedback: null,
  guessMisses: 0,
  guessLog: {} as Record<string, GuessResult>,
  hint: null as LessonState['hint'],
  seenAlternatives: [] as string[],
  autoplay: { running: false, delayMs: 1500, reply: true },
  replyAfter: null as string | null,
  refHighlight: null,
  showIdeas: true,
  hideSideLines: false,
  edit: null as MoveEdit | null,
  retry: null as RetryState | null,
  retryRounds: 0,
}

/** The tree for a mode: Study reads the book alone. */
function treeFor(
  mode: Mode,
  lesson: Lesson,
  bookTree: TreeIndex,
  userMoves: UserMove[],
): TreeIndex {
  if (mode === 'study' || !userMoves.length) return bookTree
  return indexTree({ root: graftMoves(lesson.root, userMoves) })
}

/** The nearest book node at or before `id`. */
function bookNodeOf(t: TreeIndex, id: string): string {
  let n = t.byId.get(id)
  while (n && isUserNode(n)) n = parentOf(t, n.id) ?? undefined
  return n?.id ?? t.root.id
}

export const useLesson = create<LessonState>()((set, get) => {
  /** Rebuild the tree after your moves or the mode changed, keeping the board where it is. */
  const setMoves = (userMoves: UserMove[], currentId = get().currentId) => {
    const { lesson, bookTree, mode } = get()
    if (!lesson || !bookTree) return
    const tree = treeFor(mode, lesson, bookTree, userMoves)
    set({
      userMoves,
      tree,
      currentId: tree.byId.has(currentId) ? currentId : bookNodeOf(get().tree!, currentId),
    })
  }

  /** Your move `uci` from node `fromId`: the existing child if there is one, else a new move. */
  const extend = (fromId: string, uci: string): string | null => {
    const { tree, userMoves } = get()
    if (!tree) return null
    const from = node(tree, fromId)
    const played = playUci(from.fenAfter, uci)
    if (!played) return null
    const have = from.children.find((c) => c.uci === played.uci)
    if (have) return have.id
    const id = newUserMoveId(userMoves)
    setMoves([...userMoves, { id, parentId: fromId, uci: played.uci }])
    return id
  }

  /** Move to a book node: clears off-book moves and reveals the text up to it. */
  /** Keep the first result for the move to find; later tries don't change it. */
  const logGuess = (moveId: string, result: GuessResult) => {
    const { guessLog } = get()
    if (!guessLog[moveId]) set({ guessLog: { ...guessLog, [moveId]: result } })
  }

  /** Retry mistakes: ask for target `at` (the text shows up to the position before it). */
  const askRetry = (retry: RetryState, at: number) => {
    const { tree } = get()
    if (!tree) return
    const target = node(tree, retry.targets[at])
    const parent = parentOf(tree, target.id)
    if (!parent) return
    set({
      retry: { ...retry, at, solved: false, hinted: false },
      guess: { enabled: true, side: moverOf(target) },
      revealedMain: tree.mainIndex.get(parent.id) ?? 0,
      seenAlternatives: [],
      guessFeedback: null,
      edit: null,
      autoplay: { ...get().autoplay, running: false },
    })
    goTo(parent.id)
  }

  /** Retry mistakes: end it, back to the end of the lesson with its text shown again. */
  const endRetry = () => {
    const { tree, retry } = get()
    if (!tree || !retry) return
    set({
      retry: null,
      guess: retry.guess,
      revealedMain: Math.max(retry.revealedMain, tree.mainLine.length - 1),
      guessFeedback: null,
    })
    goTo(tree.mainLine[tree.mainLine.length - 1].id)
  }

  const goTo = (id: string) => {
    const { tree, revealedMain, seenAlternatives, guess, mode, revealAll } = get()
    if (!tree || !tree.byId.has(id)) return
    // Guess the move: a side line opened before its main move was reached keeps that main
    // move hidden. The text shows the side line alone, and the main move can still be guessed.
    const guessing = guess.enabled && mode === 'study' && !revealAll
    const outerLine = variationStarts(tree, bookNodeOf(tree, id))[0]
    const outer = guessing ? outerLine : undefined
    const mainSibling = outer ? parentOf(tree, outer.id)!.children[0] : null
    const mainIdx = mainSibling ? tree.mainIndex.get(mainSibling.id) : undefined
    const early = !!outer && mainIdx !== undefined && mainIdx > revealedMain
    set({
      currentId: id,
      replyAfter: null,
      hint: null,
      temp: null,
      refHighlight: null,
      // A guess can open a side line of the introduction: its text shows with the rest of it.
      introShown: get().introShown || !!outerLine?.beforeMain,
      revealedMain: early
        ? Math.max(revealedMain, mainIdx - 1)
        : Math.max(revealedMain, anchorIndex(tree, id)),
      seenAlternatives:
        early && !seenAlternatives.includes(outer.id)
          ? [...seenAlternatives, outer.id]
          : seenAlternatives,
    })
  }

  return {
    ...initial,
    hideSideLines: sideLinesHidden(),

    load: (loaded, nodeId) => {
      const lesson = markIntroLines(loaded)
      const tree = indexTree(lesson)
      set({
        ...initial,
        lesson,
        tree,
        bookTree: tree,
        // Nothing to study when no moves were read: open the position and its text.
        mode: isPositionOnly(lesson) || !lesson.root.children.length ? 'explore' : 'study',
        currentId: lesson.root.id,
        // Guess the move is on unless the user turned it off (kept across lessons).
        guess: { enabled: get().guess.enabled, side: turnOf(lesson.startFen) },
        // The reply toggle is a preference: keep it across lessons.
        autoplay: { ...initial.autoplay, reply: get().autoplay.reply },
        hideSideLines: get().hideSideLines,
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
      if (!split) {
        if (s.temp) goTo(s.temp.baseId)
        return
      }
      // To the main-line move itself; while that move is still hidden (a guess opened the
      // side line before it), to the position before it, where it can be guessed.
      const main = split.children[0]
      const idx = s.tree.mainIndex.get(main.id)
      const hidden = !s.revealAll && idx !== undefined && idx > s.revealedMain
      goTo(hidden ? split.id : main.id)
    },

    enterVariation: () => {
      const s = get()
      if (!s.tree || s.temp) return
      const alt = shownChildren(s, node(s.tree, s.currentId))[1]
      if (alt) goTo(alt.id)
    },

    nextAlt: () => {
      const s = get()
      if (!s.tree) return
      const alt = nextAlternative(s.tree, s.currentId)
      if (alt && sideLineShown(s, alt)) goTo(alt.id)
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
        seenAlternatives: [],
        replyAfter: null,
        refHighlight: null,
        guessLog: {},
        hint: null,
        edit: null,
        retry: null,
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
      const s = get()
      const lesson = s.lesson
      if (mode === 'study' && lesson && isPositionOnly(lesson)) mode = 'explore'
      set({ mode, edit: null, autoplay: { ...s.autoplay, running: false } })
      // Leaving Study ends Retry mistakes (the lesson's text is shown again).
      if (mode !== 'study' && s.retry) {
        set({
          retry: null,
          guess: s.retry.guess,
          revealedMain: Math.max(s.retry.revealedMain, s.revealedMain),
        })
      }
      if (!lesson || !s.bookTree || !s.tree) return
      if (mode === 'study') {
        // Study reads the book alone: step back to the book move your line started from.
        set({ tree: s.bookTree, currentId: bookNodeOf(s.tree, s.currentId) })
      } else {
        setMoves(s.userMoves)
        // A line tried off the book in Study is kept as your line.
        if (s.temp && s.mode === 'study') {
          const end = get().addLine(
            s.temp.baseId,
            s.temp.moves.map((m) => m.uci),
          )
          set({ temp: null })
          if (end) goTo(end)
        }
      }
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
      // Explore keeps every line you try in the move tree.
      if (s.mode !== 'study') {
        const id = extend(s.currentId, played.uci)
        if (id) {
          set({ guessFeedback: null })
          goTo(id)
        }
        return
      }
      const cur = node(s.tree, s.currentId)
      const book = cur.children.find((c) => c.uci === played.uci)
      if (awaitingGuess(s)) {
        const main = cur.children[0]
        const retry = s.retry
        if (retry && !retry.solved && retry.targets[retry.at] === main.id) {
          // Retry mistakes: only the main move counts; anything else, guess again.
          if (book !== main) {
            set({
              guessFeedback: {
                kind: 'miss',
                played: played.san,
                book: main.san,
                nodeId: cur.id,
                sideLine: !!book,
              },
              guessMisses: s.guessMisses + 1,
            })
            return
          }
          const was = s.guessLog[main.id]
          const now: GuessResult = retry.hinted ? 'hinted' : 'found'
          const better = now === 'found' || was === 'missed'
          goTo(main.id)
          set({
            guessLog: better ? { ...get().guessLog, [main.id]: now } : get().guessLog,
            guessFeedback: { kind: 'match', played: played.san, book: main.san, nodeId: main.id },
            retry: { ...retry, solved: true },
          })
          return
        }
        if (!book || (book !== main && !sideLineShown(s, book))) {
          // In no line of the book, or in a side line while those are hidden: say so and let
          // the user guess again.
          logGuess(main.id, 'missed')
          set({
            guessFeedback: {
              kind: 'miss',
              played: played.san,
              book: main.san,
              nodeId: cur.id,
              sideLine: !!book,
            },
            guessMisses: s.guessMisses + 1,
          })
          return
        }
        // The main move or a side line the author looks at: open it.
        logGuess(main.id, book === main ? 'found' : 'missed')
        goTo(book.id)
        set({
          guessFeedback: {
            kind: book === main ? 'match' : 'alternative',
            played: played.san,
            book: main.san,
            nodeId: book.id,
          },
          replyAfter: book.id,
        })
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
        if (awaitingGuess(s)) logGuess(main.id, 'missed')
        goTo(main.id)
        const r = s.retry
        if (r && !r.solved && r.targets[r.at] === main.id) {
          set({ retry: { ...r, solved: true }, guessFeedback: null })
          return
        }
        set({ replyAfter: main.id, guessFeedback: null })
      }
    },

    showHint: () => {
      const s = get()
      if (!s.tree || !awaitingGuess(s)) return
      if (s.hint?.nodeId === s.currentId) return get().skipGuess()
      const main = node(s.tree, s.currentId).children[0]
      logGuess(main.id, 'hinted')
      const r = s.retry
      set({
        hint: { nodeId: s.currentId, level: 1 },
        guessFeedback: null,
        retry: r && r.targets[r.at] === main.id ? { ...r, hinted: true } : r,
      })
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
    setHideSideLines: (hideSideLines) => {
      saveSideLinesHidden(hideSideLines)
      set({ hideSideLines })
      const s = get()
      if (!hideSideLines || !s.tree || s.mode === 'play') return
      // The board leaves a side line that would now be hidden, for the main move beside it.
      const outer = variationStarts(s.tree, s.currentId)[0]
      if (outer && !sideLineShown({ ...s, currentId: s.tree.root.id }, outer)) {
        set({ guessFeedback: null })
        get().backToMainLine()
      }
    },

    startEdit: (edit) => {
      const s = get()
      if (!s.tree) return
      const at = edit.kind === 'replace' ? parentOf(s.tree, edit.nodeId)?.id : edit.parentId
      if (!at) return
      goTo(at)
      set({ edit, guessFeedback: null, autoplay: { ...s.autoplay, running: false } })
    },
    cancelEdit: () => set({ edit: null }),

    replaceLesson: (replaced, nodeId) => {
      const lesson = markIntroLines(replaced)
      const s = get()
      const bookTree = indexTree(lesson)
      const tree = treeFor(s.mode, lesson, bookTree, s.userMoves)
      set({ lesson, bookTree, tree, temp: null, retry: null, currentId: tree.root.id })
      goTo(tree.byId.has(nodeId) ? nodeId : tree.root.id)
    },

    startRetry: () => {
      const s = get()
      if (!s.tree) return
      const targets = retryTargets(s.tree, s.guessLog)
      if (!targets.length) return
      askRetry(
        {
          targets,
          at: 0,
          solved: false,
          hinted: false,
          guess: s.guess,
          revealedMain: s.revealedMain,
        },
        0,
      )
    },

    nextRetry: () => {
      const { retry } = get()
      if (!retry) return
      if (retry.at + 1 < retry.targets.length) askRetry(retry, retry.at + 1)
      else {
        endRetry()
        set({ retryRounds: get().retryRounds + 1 })
      }
    },

    stopRetry: endRetry,

    setUserMoves: (moves) => setMoves(moves),

    deleteLine: (id) => {
      const s = get()
      if (!s.tree || !isUserNode({ id })) return
      const parent = parentOf(s.tree, id)
      const inside = s.tree.byId.has(s.currentId) && pathIds(s.tree, s.currentId).has(id)
      setMoves(deleteFrom(s.userMoves, id), inside && parent ? parent.id : s.currentId)
      if (inside && parent) goTo(parent.id)
    },

    clearUserMoves: () => {
      const s = get()
      if (!s.tree) return
      const at = bookNodeOf(s.tree, s.currentId)
      setMoves([], at)
      goTo(at)
    },

    addLine: (baseId, ucis) => {
      let at: string | null = get().tree?.byId.has(baseId) ? baseId : null
      for (const uci of ucis) {
        if (!at) return null
        at = extend(at, uci)
      }
      return at
    },
  }
})

/** Ids of the node and every node before it. */
function pathIds(t: TreeIndex, id: string): Set<string> {
  const out = new Set<string>()
  for (let n: MoveNode | null = node(t, id); n; n = parentOf(t, n.id)) out.add(n.id)
  return out
}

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
  // In a side line opened by a guess too: the reply is that line's next move.
  return !!next && moverOf(next) !== s.guess.side
}

/** Guess the move score so far: moves found on the first try, out of the moves asked. */
export function guessScore(log: Record<string, GuessResult>): {
  found: number
  hinted: number
  asked: number
} {
  const r = Object.values(log)
  return {
    found: r.filter((x) => x === 'found').length,
    hinted: r.filter((x) => x === 'hinted').length,
    asked: r.length,
  }
}

/** Main-line moves not found on the first try (missed, or found after a hint), in order. */
export function retryTargets(t: TreeIndex, log: Record<string, GuessResult>): string[] {
  return t.mainLine
    .slice(1)
    .filter((n) => log[n.id] === 'missed' || log[n.id] === 'hinted')
    .map((n) => n.id)
}

/** The board is on the last move of the main line, in Study (the lesson is done). */
export function atLessonEnd(s: Pick<LessonState, 'tree' | 'currentId' | 'temp' | 'mode'>): boolean {
  if (!s.tree || s.mode !== 'study' || s.temp) return false
  const last = s.tree.mainLine[s.tree.mainLine.length - 1]
  return s.tree.mainLine.length > 1 && last.id === s.currentId
}

/** At the start, before "Read the author's intro": the intro's text and ideas stay hidden. */
export function introHidden(
  s: Pick<
    LessonState,
    'tree' | 'lesson' | 'currentId' | 'introShown' | 'revealAll' | 'revealedMain'
  >,
): boolean {
  return (
    !!s.tree &&
    !!s.lesson &&
    hasIntro(s.lesson) &&
    s.currentId === s.tree.root.id &&
    !s.introShown &&
    !s.revealAll &&
    s.revealedMain === 0
  )
}
