// SPDX-License-Identifier: GPL-3.0-or-later
// Client for the extract API (PRD §16).
import type { Lesson } from '../types/lesson'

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

const BASE = '/api/v1'
export const MAX_SIDE = 2500

export async function startExtract(
  image: Blob,
  style = 'figurine-wb',
  startFen?: string,
): Promise<string> {
  const form = new FormData()
  form.append('image', image, 'page')
  form.append('style', style)
  // A position confirmed in the review step: the server skips reading the board.
  if (startFen) form.append('startFen', startFen)
  const r = await fetch(`${BASE}/extract`, { method: 'POST', body: form })
  const body = await r.json().catch(() => ({}))
  if (!r.ok) {
    const e = body.error ?? {}
    throw new ApiError(e.code ?? 'NETWORK', e.message ?? `The server answered ${r.status}.`)
  }
  return body.jobId as string
}

export async function getJob(id: string): Promise<JobView> {
  const r = await fetch(`${BASE}/jobs/${id}`)
  if (r.status === 404) throw new ApiError('NOT_FOUND', 'The result expired. Please try again.')
  if (!r.ok) throw new ApiError('NETWORK', `The server answered ${r.status}.`)
  return (await r.json()) as JobView
}

/** Poll a job until it ends. `signal` cancels it. */
export async function waitForJob(
  id: string,
  onUpdate: (job: JobView) => void,
  signal?: AbortSignal,
  intervalMs = 1000,
): Promise<JobView> {
  for (;;) {
    if (signal?.aborted) throw new DOMException('Cancelled', 'AbortError')
    const job = await getJob(id)
    onUpdate(job)
    if (job.status === 'done' || job.status === 'error') return job
    await new Promise((r) => setTimeout(r, intervalMs))
  }
}

/** Scale a photo down to at most MAX_SIDE px on its long side before upload. */
export async function downscale(file: File): Promise<Blob> {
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
    'No chess diagram was found. Take the photo straight on, with the whole diagram in view.',
  BOARD_INVALID: 'The diagram was read, but the position is not legal. A clearer photo may help.',
  SIDE_TO_MOVE_UNKNOWN: 'It was not clear who is to move.',
  TEXT_UNREADABLE: 'No moves in bold were found in the text next to the diagram.',
  ILLEGAL_MOVE:
    'A move in the text is not legal in its position, so the text was probably misread.',
  VARIATION_UNANCHORED: 'A variation in the text could not be matched to a move.',
  RATE_LIMITED: 'Too many pages for now. Please try again later.',
  TIMEOUT: 'Reading the page took too long. Please try again.',
  MODEL_MISSING: 'The server is not set up yet (the board model is missing).',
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
export async function readBoard(image: Blob, style = 'figurine-wb'): Promise<BoardRead> {
  const form = new FormData()
  form.append('image', image, 'page')
  form.append('style', style)
  const r = await fetch(`${BASE}/board`, { method: 'POST', body: form })
  const body = await r.json().catch(() => ({}))
  if (!r.ok) {
    const e = body.error ?? {}
    throw new ApiError(e.code ?? 'NETWORK', e.message ?? `The server answered ${r.status}.`)
  }
  return body as BoardRead
}
