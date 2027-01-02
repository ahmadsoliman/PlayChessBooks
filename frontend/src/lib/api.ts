// SPDX-License-Identifier: GPL-3.0-or-later
// Client for the extract API (PRD §16).
import { accessToken } from './auth'
import type { Lesson, TextRun as LessonTextRun } from '../types/lesson'

export type JobStep = 'layout' | 'board' | 'text' | 'tree'

export interface JobError {
  code: string
  message: string
  detail: { move?: string; line?: string; sentence?: string; [k: string]: unknown }
}

export interface JobView {
  status: 'queued' | 'running' | 'done' | 'error'
  step?: JobStep
  lesson?: Lesson
  pgn?: string
  error?: JobError
  partial?: { startFen?: string }
}

export class ApiError extends Error {
  code: string
  constructor(code: string, message: string) {
    super(message)
    this.code = code
  }
}

// Same origin by default (Caddy or the Vite dev proxy). When the API runs elsewhere, e.g.
// Cloud Run behind a Cloudflare Pages frontend, VITE_API_BASE is its address at build time.
const BASE = `${((import.meta.env.VITE_API_BASE as string | undefined) ?? '').replace(/\/$/, '')}/api/v1`

/** The signed-in user's access token: the API answers 401 without it. */
async function authHeaders(): Promise<Record<string, string>> {
  const token = await accessToken()
  return token ? { Authorization: `Bearer ${token}` } : {}
}
export const MAX_SIDE = 2500

/** POST a form to the API; an error answer becomes an ApiError with the server's code. */
async function postForm<T>(
  path: string,
  fields: Record<string, string | Blob | Blob[] | undefined>,
) {
  const form = new FormData()
  for (const [k, v] of Object.entries(fields)) {
    if (v === undefined) continue
    if (Array.isArray(v)) v.forEach((blob, i) => form.append(k, blob, `part-${i + 2}`))
    else if (v instanceof Blob) form.append(k, v, 'page')
    else form.append(k, v)
  }
  const r = await fetch(`${BASE}${path}`, {
    method: 'POST',
    body: form,
    headers: await authHeaders(),
  })
  const body = await r.json().catch(() => ({}))
  if (!r.ok) {
    const e = body.error ?? {}
    throw new ApiError(e.code ?? 'NETWORK', e.message ?? `The server answered ${r.status}.`)
  }
  return body as T
}

/**
 * Read page text the user fixed in the move review again (no image, no reader): the
 * lesson as the text now reads, every move checked again.
 */
export async function reread(startFen: string, paragraphs: LessonTextRun[][]): Promise<Lesson> {
  const r = await fetch(`${BASE}/reread`, {
    method: 'POST',
    body: JSON.stringify({ startFen, paragraphs }),
    headers: { 'Content-Type': 'application/json', ...(await authHeaders()) },
  })
  const body = await r.json().catch(() => ({}))
  if (!r.ok) {
    const e = body.error ?? {}
    throw new ApiError(e.code ?? 'NETWORK', e.message ?? `The server answered ${r.status}.`)
  }
  return (body as { lesson: Lesson }).lesson
}

/** A run of the PDF's own text inside a lesson region (PRD §24.5). */
export interface TextRun {
  text: string
  x0: number
  y0: number
  x1: number
  y1: number
  size: number
  bold: boolean
  font: string
  part: number
}

const shortNumbers = (_key: string, value: unknown) =>
  typeof value === 'number' ? Math.round(value * 100) / 100 : value

export async function startExtract(
  image: Blob,
  style = 'figurine-wb',
  startFen?: string,
  textLayer?: TextRun[],
  continuations: Blob[] = [],
  /** Read this saved lesson's page a second time: works once per lesson (REREAD_USED). */
  rereadOf?: string,
): Promise<string> {
  // A position confirmed in the review step: the server skips reading the board.
  // Continuations hold where the text goes on (next column, next page, more photos).
  const body = await postForm<{ jobId: string }>('/extract', {
    image,
    style,
    startFen,
    // Shorter numbers: the server takes 1 MB of text, and a lesson can have 20 parts.
    textLayer: textLayer?.length ? JSON.stringify(textLayer, shortNumbers) : undefined,
    continuations: continuations.length ? continuations : undefined,
    rereadOf,
  })
  return body.jobId
}

/** A job's state. The server answers when there is news, so this can take most of a minute.
 * `step`: the step already shown, so that a change made in the meantime comes back at once. */
export async function getJob(id: string, step?: JobStep, signal?: AbortSignal): Promise<JobView> {
  const r = await fetch(`${BASE}/jobs/${id}${step ? `?step=${step}` : ''}`, {
    headers: await authHeaders(),
    signal,
  })
  if (r.status === 401) throw new ApiError('AUTH_REQUIRED', ERROR_HELP.AUTH_REQUIRED)
  if (r.status === 404) throw new ApiError('NOT_FOUND', 'The result expired. Please try again.')
  if (!r.ok) throw new ApiError('NETWORK', `The server answered ${r.status}.`)
  return (await r.json()) as JobView
}

/** How long polling keeps retrying when the network or the server fails for a moment. */
export const POLL_GRACE_MS = 30_000

/** Ask for a job until it ends. `signal` cancels it.
 *
 * Each request stays open until the job has news, and the next one starts at once: on Cloud Run
 * the server only works while a request is open, so a pause between two would hold up the page.
 * It waits `intervalMs` only after a quick answer without news (an older server). A failed poll (a
 * network blip on a phone, a proxy restart) is retried with backoff for up to POLL_GRACE_MS; only
 * an expired job or a longer outage ends the wait with an error. */
export async function waitForJob(
  id: string,
  onUpdate: (job: JobView) => void,
  signal?: AbortSignal,
  intervalMs = 1000,
  graceMs = POLL_GRACE_MS,
): Promise<JobView> {
  let failingSince: number | null = null
  let delay = intervalMs
  let last: JobView | null = null
  for (;;) {
    if (signal?.aborted) throw new DOMException('Cancelled', 'AbortError')
    let job: JobView | null = null
    const asked = Date.now()
    try {
      job = await getJob(id, last?.step, signal)
      failingSince = null
      delay = intervalMs
    } catch (e) {
      if (signal?.aborted) throw new DOMException('Cancelled', 'AbortError')
      if (e instanceof ApiError && (e.code === 'NOT_FOUND' || e.code.startsWith('AUTH_'))) throw e
      const now = Date.now()
      failingSince ??= now
      if (now - failingSince >= graceMs) {
        throw e instanceof ApiError
          ? e
          : new ApiError('NETWORK', 'Lost the connection to the server. Please try again.')
      }
      delay = Math.min(delay * 2, 8000)
    }
    if (job) {
      onUpdate(job)
      if (job.status === 'done' || job.status === 'error') return job
      const news = job.status !== last?.status || job.step !== last?.step
      last = job
      if (news || Date.now() - asked >= intervalMs) continue
    }
    await sleep(delay, signal)
  }
}

/** How often, and how long apart, starting a reading is retried while the account's other
 * reading still runs (BUSY). */
export const BUSY_RETRIES = 6
export const BUSY_WAIT_MS = 5000

/** Start reading a page and wait for the result.
 *
 * The server keeps running readings in memory, so a deploy or a scale-down loses them and the
 * poll answers 404. The page is then sent again, once, before giving up. When the account's
 * other reading is still running (BUSY), it waits a little and tries again. `resend` false: a
 * lost reading is not sent again (a page is re-read only once). */
export async function extractAndWait(
  start: () => Promise<string>,
  onUpdate: (job: JobView) => void,
  signal?: AbortSignal,
  opts: { busyRetries?: number; busyWaitMs?: number; intervalMs?: number; resend?: boolean } = {},
): Promise<JobView> {
  const { busyRetries = BUSY_RETRIES, busyWaitMs = BUSY_WAIT_MS, intervalMs, resend = true } = opts
  const startOnce = async (): Promise<string> => {
    for (let attempt = 0; ; attempt++) {
      try {
        return await start()
      } catch (e) {
        if (!(e instanceof ApiError && e.code === 'BUSY') || attempt >= busyRetries) throw e
        await sleep(busyWaitMs, signal)
        if (signal?.aborted) throw new DOMException('Cancelled', 'AbortError')
      }
    }
  }
  for (let sent = 1; ; sent++) {
    const id = await startOnce()
    try {
      return await waitForJob(id, onUpdate, signal, intervalMs)
    } catch (e) {
      const lost = e instanceof ApiError && e.code === 'NOT_FOUND'
      if (!lost || !resend || sent >= 2 || signal?.aborted) throw e
    }
  }
}

function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    const t = setTimeout(done, ms)
    function done() {
      clearTimeout(t)
      signal?.removeEventListener('abort', done)
      resolve()
    }
    signal?.addEventListener('abort', done, { once: true })
  })
}

/** Scale a photo down to at most MAX_SIDE px on its long side before upload. */
export async function downscale(file: Blob): Promise<Blob> {
  if (typeof createImageBitmap !== 'function') return file
  let bitmap: ImageBitmap
  try {
    bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' })
  } catch {
    return file // e.g. HEIC in browsers that can't decode it: the server handles it
  }
  const scale = MAX_SIDE / Math.max(bitmap.width, bitmap.height)
  if (scale >= 1) {
    bitmap.close()
    return file
  }
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(bitmap.width * scale)
  canvas.height = Math.round(bitmap.height * scale)
  canvas.getContext('2d')!.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
  bitmap.close()
  return await new Promise<Blob>((resolve) =>
    canvas.toBlob((b) => resolve(b ?? file), 'image/jpeg', 0.92),
  )
}

export const ERROR_HELP: Record<string, string> = {
  BAD_IMAGE: 'The file could not be read as an image. Try a JPG or PNG photo.',
  BOARD_NOT_FOUND:
    'No chess diagram was found. Take the photo straight on, with the whole diagram in view, or set up the board by hand.',
  BOARD_INVALID:
    'The diagram was read, but the position is not legal. Try a clearer photo, or set up the board by hand.',
  SIDE_TO_MOVE_UNKNOWN: 'It was not clear who is to move.',
  TEXT_UNREADABLE: 'No moves in bold were found in the text next to the diagram.',
  ILLEGAL_MOVE:
    'A move in the text is not legal in its position, so the text was probably misread.',
  VARIATION_UNANCHORED: 'A variation in the text could not be matched to a move.',
  RATE_LIMITED: 'Too many pages for now. Please try again later.',
  BUSY: 'A page from your account is still being read. Please wait a minute and try again.',
  TIMEOUT: 'Reading the page took too long. Please try again.',
  MODEL_MISSING: 'The server is not set up yet (the board model is missing).',
  REREAD_USED: 'A page can be read again only once.',
  AUTH_REQUIRED: 'Please sign in again to read pages.',
  AUTH_INVALID: 'Please sign in again to read pages.',
  AUTH_EXPIRED: 'Your session expired. Please sign in again.',
  AUTH_UNAVAILABLE: 'Sign-in can’t be checked right now. Please try again in a moment.',
  AUTH_NOT_CONFIGURED: 'The server is not set up for accounts yet.',
}

export interface BoardRead {
  fen: string
  lowConfidence: string[]
  flipped: boolean
  sideKnown: boolean
  /** Where the diagram is in the photo, as fractions of its size: x0, y0, x1, y1. */
  boardBox?: [number, number, number, number] | null
}

/** Read only the board from a photo, for the editor and the review step (PRD §22.3). */
export const readBoard = (image: Blob, style = 'figurine-wb') =>
  postForm<BoardRead>('/board', { image, style })

/** Box on a page as fractions of its width and height: x0, y0, x1, y1. */
export type PageBox = [number, number, number, number]

export interface FoundRegion {
  id: string
  boxes: PageBox[]
  /** The diagram it starts from; null for a game that starts at its title. */
  boardBox: PageBox | null
  kind: 'lesson' | 'position'
  score: number
  continues: boolean
  /** A title over several columns: the boxes start under it. */
  title?: PageBox | null
}

export interface PageRegions {
  regions: FoundRegion[]
  columns: [number, number][]
  lead: PageBox | null
  /** The lead, then the heads of the next columns while each fills its column. */
  leadParts?: PageBox[]
  /** The lead fills the last column too: the lesson goes on to the next page. */
  leadContinues?: boolean
  /** The lead of a game that started at its title, when it goes on past diagrams here. */
  gameLead?: PageTextRun | null
  /** Text that belongs to no lesson. */
  rest?: PageTextRun[]
}

/** Text in reading order over a page, and whether it goes on to the next one. */
export interface PageTextRun {
  parts: PageBox[]
  continues: boolean
}

/** Text on a page for finding lessons, in page fractions (PRD §24.8). */
export interface PageText {
  text: string
  x0: number
  y0: number
  x1: number
  y1: number
  size: number
  bold: boolean
}

/** Find the lessons on one book page (PRD §24.3). */
export const detectRegions = (image: Blob, text?: PageText[], style = 'figurine-wb') =>
  postForm<PageRegions>('/regions', {
    image,
    style,
    text: text?.length ? JSON.stringify(text) : undefined,
  })
