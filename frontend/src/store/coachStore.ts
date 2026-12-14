// SPDX-License-Identifier: GPL-3.0-or-later
// The AI coach on the lesson screen: whether it is there and turned on, the conversation for
// each position, and the short tips in the Guess the move bar.
import { create } from 'zustand'
import {
  askCoach,
  coachAvailable,
  coachErrorText,
  type CoachKind,
  type CoachReply,
  type CoachRequest,
  type CoachTurn,
} from '../lib/coach'
import { repo } from '../lib/repo'

export const ENABLED_KEY = 'coach:enabled'
export const MISS_TIPS_KEY = 'coach:missTips'

/** One turn of a conversation: the user's question, or the coach's answer. */
export interface Turn {
  role: 'user' | 'coach'
  text: string
  kind?: CoachKind
  reply?: CoachReply
  /** Where each position of the answer stands (id → FEN), so its moves can go on the board. */
  positions?: Record<string, string>
  error?: boolean
}

/** A short answer in the Guess the move bar (a missed guess, a coach hint). */
export interface Tip {
  loading: boolean
  reply?: CoachReply
  positions?: Record<string, string>
  error?: string
  hidden?: boolean
}

export interface CoachState {
  /** The server has the coach turned on. */
  available: boolean
  /** The user's setting: show the Coach button and tips. */
  enabled: boolean
  /** The user's setting: explain missed guesses without being asked. */
  missTips: boolean
  /** The Coach panel is open. */
  open: boolean
  /** Conversations, by position (threadKey). */
  threads: Record<string, Turn[]>
  /** The thread waiting for an answer. */
  loading: string | null
  /** Coach questions left today, from the last answer. */
  remaining: number | null
  tips: Record<string, Tip>

  init: () => Promise<void>
  setOpen: (open: boolean) => void
  setEnabled: (v: boolean) => void
  setMissTips: (v: boolean) => void
  /**
   * Ask in the conversation of `key`. `build` gathers the facts (it may run the engine); the
   * question shows at once. A new question cancels the one still waiting.
   */
  ask: (
    key: string,
    question: { text: string; kind: CoachKind },
    build: () => Promise<CoachRequest>,
  ) => Promise<void>
  /** A tip for `key`, asked once (again only after an error). */
  tip: (key: string, build: () => Promise<CoachRequest>, force?: boolean) => Promise<void>
  hideTip: (key: string, hidden: boolean) => void
  /** Forget conversations and tips (a new lesson). */
  reset: () => void
}

/** The conversation for a position of a lesson. */
export const threadKey = (lessonId: string, fen: string) => `${lessonId}|${fen}`

/** An answer as plain text, for the chat history sent with the next question. */
export function replyText(reply: Pick<CoachReply, 'paragraphs'>): string {
  return reply.paragraphs
    .map((p) =>
      p.map((s) => (s.kind === 'text' ? s.text : s.moves.map((m) => m.san).join(' '))).join(''),
    )
    .join('\n')
}

/** The turns of a conversation as the server takes them: the last 10, text only. */
export function historyOf(turns: Turn[]): CoachTurn[] {
  return turns
    .filter((t) => !t.error && t.text)
    .slice(-10)
    .map((t) => ({ role: t.role, text: t.text }))
}

const positionsOf = (req: CoachRequest) =>
  Object.fromEntries(req.positions.map((p) => [p.id, p.fen]))

function readLocal(key: string, fallback: boolean): boolean {
  try {
    const v = localStorage.getItem(`pcb-${key}`)
    return v === null ? fallback : v === 'true'
  } catch {
    return fallback
  }
}

function save(key: string, value: boolean) {
  try {
    localStorage.setItem(`pcb-${key}`, String(value))
  } catch {
    /* private mode */
  }
  try {
    void repo()
      .putSettings([{ key, value }])
      .catch(() => undefined)
  } catch {
    /* signed out: the browser keeps it */
  }
}

let controller: AbortController | null = null

export const useCoach = create<CoachState>()((set, get) => ({
  available: false,
  enabled: readLocal(ENABLED_KEY, true),
  missTips: readLocal(MISS_TIPS_KEY, true),
  open: false,
  threads: {},
  loading: null,
  remaining: null,
  tips: {},

  init: async () => {
    const [available, enabled, missTips] = await Promise.all([
      coachAvailable(),
      setting(ENABLED_KEY),
      setting(MISS_TIPS_KEY),
    ])
    set({
      available,
      ...(enabled !== undefined ? { enabled } : {}),
      ...(missTips !== undefined ? { missTips } : {}),
    })
  },

  setOpen: (open) => set({ open }),
  setEnabled: (enabled) => {
    save(ENABLED_KEY, enabled)
    set({ enabled, ...(enabled ? {} : { open: false }) })
  },
  setMissTips: (missTips) => {
    save(MISS_TIPS_KEY, missTips)
    set({ missTips })
  },

  ask: async (key, question, build) => {
    controller?.abort()
    const mine = new AbortController()
    controller = mine
    const add = (turn: Turn) =>
      set((s) => ({ threads: { ...s.threads, [key]: [...(s.threads[key] ?? []), turn] } }))
    add({ role: 'user', text: question.text, kind: question.kind })
    set({ loading: key })
    try {
      const req = await build()
      if (mine.signal.aborted) return
      const reply = await askCoach(req, mine.signal)
      add({
        role: 'coach',
        text: replyText(reply),
        kind: question.kind,
        reply,
        positions: positionsOf(req),
      })
      set({ remaining: reply.remaining ?? get().remaining })
    } catch (e) {
      if (mine.signal.aborted) return
      add({ role: 'coach', text: coachErrorText(e), error: true })
    } finally {
      if (controller === mine) {
        controller = null
        set({ loading: null })
      }
    }
  },

  tip: async (key, build, force) => {
    const have = get().tips[key]
    if (have && (have.loading || (!force && !have.error))) return
    const put = (t: Tip) => set((s) => ({ tips: { ...s.tips, [key]: t } }))
    put({ loading: true })
    try {
      const req = await build()
      const reply = await askCoach(req)
      put({ loading: false, reply, positions: positionsOf(req) })
      set({ remaining: reply.remaining ?? get().remaining })
    } catch (e) {
      put({ loading: false, error: coachErrorText(e) || 'The coach couldn’t answer.' })
    }
  },

  hideTip: (key, hidden) =>
    set((s) => (s.tips[key] ? { tips: { ...s.tips, [key]: { ...s.tips[key], hidden } } } : s)),

  reset: () => {
    controller?.abort()
    controller = null
    set({ threads: {}, tips: {}, loading: null })
  },
}))

async function setting(key: string): Promise<boolean | undefined> {
  try {
    const v = await repo().getSetting<unknown>(key)
    if (typeof v !== 'boolean') return undefined
    try {
      localStorage.setItem(`pcb-${key}`, String(v))
    } catch {
      /* private mode */
    }
    return v
  } catch {
    return undefined
  }
}
