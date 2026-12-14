// SPDX-License-Identifier: GPL-3.0-or-later
// The AI coach (docs/ai-coach.md): the browser gathers the facts (positions, Stockfish lines,
// the author's text near the move), the server asks Gemini to put them into words and checks
// every move in the answer before it comes back. Nothing here is sent until the user asks.
import { accessToken } from './auth'
import { ApiError } from './api'
import { EngineWorker } from './engine/EngineWorker'
import type { EngineLine } from './engine/uci'
import { playSan } from './position'
import type { TextBlock } from '../types/lesson'

export type CoachKind =
  'why_move' | 'why_not_guess' | 'ask' | 'explain_text' | 'hint' | 'summary' | 'plan' | 'review'

/** One Stockfish line, from White's point of view (as EngineLine). */
export interface CoachEngineLine {
  pv: string[]
  cp?: number
  mate?: number
  depth: number
}

/**
 * A position the answer may talk about. `id` is how the answer names it ("before", "after",
 * "guess", "whatif", "m12"); `label` says what it is in words ("before 14.Nf3").
 */
export interface CoachPosition {
  id: string
  fen: string
  label: string
  engine: CoachEngineLine[]
}

/** A move from one of the positions, in UCI. */
export interface CoachMove {
  from: string
  uci: string
}

export interface CoachTurn {
  role: 'user' | 'coach'
  text: string
}

export interface CoachRequest {
  kind: CoachKind
  positions: CoachPosition[]
  /** The position the question is about (an id from `positions`). */
  focus: string
  /** The move being explained (why_move). */
  move?: CoachMove
  /** The user's guess (why_not_guess). */
  guess?: CoachMove
  /** The book's move; for `hint` it is never named in the answer. */
  bookMove?: CoachMove
  /** The author's text near the move, as plain text, nearest first. */
  bookText: string[]
  /** summary: the main line with the author's comments, as plain text. */
  lessonText?: string
  question?: string
  history?: CoachTurn[]
  /** summary: book moves the user didn't find in Guess the move (SAN). */
  missed?: string[]
  /** plan, review: the side the user plays. */
  side?: 'w' | 'b'
}

export interface CoachLineMove {
  san: string
  uci: string
  fenAfter: string
}

export type CoachSegment =
  | { kind: 'text'; text: string }
  | {
      kind: 'line'
      /** The position the line starts from (an id from the request's positions). */
      from: string
      moves: CoachLineMove[]
      /** Where the line comes from: Stockfish, the book, the game played, or the coach. */
      source: 'engine' | 'book' | 'game' | null
    }

export interface CoachReply {
  paragraphs: CoachSegment[][]
  /** Coach questions left today, when the server counts them. */
  remaining: number | null
  /** Sentences dropped because a move or claim in them could not be checked. */
  dropped: number
}

/** Limits that match the server's (backend/app/coach/models.py). */
export const COACH_LIMITS = {
  positions: 12,
  bookText: 8,
  bookTextChars: 2000,
  lessonTextChars: 20000,
  question: 500,
  history: 10,
  historyChars: 2000,
}

export const COACH_DISCLAIMER =
  'AI explanations can be wrong. The book and the engine are the source of truth.'

const BASE = `${((import.meta.env.VITE_API_BASE as string | undefined) ?? '').replace(/\/$/, '')}/api/v1`

async function headers(): Promise<Record<string, string>> {
  const token = await accessToken()
  return {
    'Content-Type': 'application/json',
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
  }
}

/** Trim a request to the server's limits, so a long lesson never makes it refuse. */
export function clampRequest(req: CoachRequest): CoachRequest {
  const L = COACH_LIMITS
  const cut = (s: string, n: number) => (s.length > n ? s.slice(0, n) : s)
  return {
    ...req,
    positions: req.positions
      .slice(0, L.positions)
      .map((p) => ({ ...p, engine: p.engine.slice(0, 3) })),
    bookText: req.bookText
      .filter((t) => t.trim())
      .slice(0, L.bookText)
      .map((t) => cut(t, L.bookTextChars)),
    lessonText: req.lessonText === undefined ? undefined : cut(req.lessonText, L.lessonTextChars),
    question: req.question === undefined ? undefined : cut(req.question, L.question),
    history: req.history
      ?.slice(-L.history)
      .map((t) => ({ ...t, text: cut(t.text, L.historyChars) })),
    missed: req.missed?.slice(0, 30),
  }
}

/** Ask the coach. Errors come back as ApiError: COACH_LIMIT, COACH_OFF, PROVIDER_ERROR, ... */
export async function askCoach(req: CoachRequest, signal?: AbortSignal): Promise<CoachReply> {
  const r = await fetch(`${BASE}/coach`, {
    method: 'POST',
    headers: await headers(),
    body: JSON.stringify(clampRequest(req)),
    signal,
  })
  const body = await r.json().catch(() => ({}))
  if (!r.ok) {
    const e = body.error ?? {}
    throw new ApiError(e.code ?? 'NETWORK', e.message ?? `The server answered ${r.status}.`)
  }
  return body as CoachReply
}

let status: Promise<boolean> | null = null

/** Whether the server has the coach turned on (GET /coach). Asked once per page load. */
export function coachAvailable(): Promise<boolean> {
  status ??= (async () => {
    try {
      const r = await fetch(`${BASE}/coach`, { headers: await headers() })
      if (!r.ok) return false
      const body = (await r.json()) as { enabled?: boolean }
      return !!body.enabled
    } catch {
      return false
    }
  })()
  return status
}

/** For tests. */
export function resetCoachAvailable() {
  status = null
}

/** Engine lines as the coach takes them. */
export function toCoachLines(lines: EngineLine[]): CoachEngineLine[] {
  return lines.slice(0, 3).map((l) => ({
    pv: l.pv.slice(0, 10),
    depth: l.depth,
    ...('mate' in l.score ? { mate: l.score.mate } : { cp: l.score.cp }),
  }))
}

let coachEngine: EngineWorker | null = null
let coachReady: Promise<void> | null = null
let queue: Promise<unknown> = Promise.resolve()

/**
 * Stockfish's best three lines for `fen` (about `ms` milliseconds), on an engine of the
 * coach's own so it never disturbs the analysis or the opponent in Play. Searches queue.
 */
export function analyse(fen: string, ms = 1000): Promise<CoachEngineLine[]> {
  if (!coachEngine) {
    coachEngine = new EngineWorker()
    coachReady = coachEngine.setOptions({ MultiPV: 3, UCI_LimitStrength: false, 'Skill Level': 20 })
  }
  const engine = coachEngine
  const run = queue.then(async () => {
    await coachReady
    const lines: EngineLine[] = []
    await engine.search(fen, `movetime ${ms}`, (l) => {
      lines[l.multipv - 1] = l
    })
    return toCoachLines(lines.filter(Boolean))
  })
  queue = run.catch(() => undefined)
  return run
}

/** The author's text as plain text: moves and squares keep the words the book used. */
export function blocksToText(blocks: TextBlock[]): string {
  return blocks
    .map((b) => b.segments.map((s) => s.text).join(''))
    .join('\n')
    .replace(/[ \t]+/g, ' ')
    .trim()
}

/**
 * Moves the user names in a question that are legal in `fen` ("what about ...g5?",
 * "why not Nxe5"), in the order they appear, without repeats.
 */
export function movesInQuestion(
  fen: string,
  question: string,
): { san: string; uci: string; fen: string }[] {
  const out: { san: string; uci: string; fen: string }[] = []
  const re =
    /(?:^|[\s(,.;:!?"'])(?:\d+\.+\s*)?\.{0,3}((?:[KQRBN][a-h]?[1-8]?x?[a-h][1-8]|[a-h]x[a-h][1-8]|[a-h][1-8])(?:=?[QRBN])?[+#]?|O-O(?:-O)?)/g
  for (const m of question.matchAll(re)) {
    // "the knight on f3" names a square, not the pawn move f3.
    const before = question.slice(0, m.index).trimEnd().split(/\s+/).pop()?.toLowerCase() ?? ''
    if (
      /^[a-h][1-8]/.test(m[1]) &&
      !m[0].includes('.') &&
      /^(on|to|at|from|the|square|of|and|or)$/.test(before)
    )
      continue
    const played = playSan(fen, m[1])
    if (played && !out.some((o) => o.uci === played.uci)) out.push(played)
  }
  return out
}

/** Friendly words for the coach's errors. */
export function coachErrorText(e: unknown): string {
  if (e instanceof ApiError) {
    if (e.code === 'COACH_LIMIT')
      return e.message || "You've used today's coach questions. They reset at midnight UTC."
    if (e.code === 'COACH_BUSY') return 'One question at a time, please. Try again in a minute.'
    if (e.code === 'COACH_OFF') return "The coach isn't available on this server."
    if (e.code === 'AUTH_REQUIRED') return 'Sign in to ask the coach.'
    return e.message || "The coach couldn't answer. Try again in a moment."
  }
  if (e instanceof DOMException && e.name === 'AbortError') return ''
  return "The coach couldn't be reached. Check your connection and try again."
}
