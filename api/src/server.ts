// SPDX-License-Identifier: GPL-3.0-or-later
// Starts the Python backend's container and sends requests to it. There is only ever one: page
// readings live in its memory (backend/app/jobs.py), so every request must reach the same one.
import { problem } from './env'

export const PORT = 8080
/** Cloudflare's instance type: ½ vCPU, 4 GiB, 8 GB of disk. The next one up, standard-2, has 1 vCPU
 * (as Cloud Run had) and 6 GiB. CI times both on test pages (container-size). */
export const SIZE = 'standard-1'
/** How long it stays up after the last request. Billed while up. */
export const IDLE_MS = 5 * 60_000
const START_LIMIT_MS = 90_000
const STOP_LIMIT_MS = 10_000
const LOGS_LIMIT_MS = 3_000
const SIGTERM = 15

/** The Worker's variables and secrets that the backend gets (backend/app/settings.py). */
export const SETTINGS = [
  'SUPABASE_URL', 'SUPABASE_PUBLISHABLE_KEY', 'AUTH_REQUIRED', 'CORS_ORIGINS', 'CORS_ORIGIN_REGEX',
  'TRUST_PROXY_HEADERS', 'TEXT_READER', 'GEMINI_MODEL', 'GEMINI_THINKING_LEVEL', 'GEMINI_STRUCTURED',
  'LLM_FALLBACK', 'TEXT_CROSS_CHECK', 'LLAMAPARSE_TIER', 'LLAMAPARSE_BASE_URL', 'LLAMAPARSE_DAILY_CAP',
  'LLAMAPARSE_TIMEOUT_S', 'COACH_ENABLED', 'COACH_MODEL', 'COACH_MAX_OUTPUT_TOKENS', 'PADDLE_ENV',
  'MAX_UPLOAD_MB', 'RATE_LIMIT_PER_IP', 'JOB_TIMEOUT_S', 'TMP_DIR',
  // Secrets
  'GEMINI_API_KEY', 'LLAMA_CLOUD_API_KEY', 'PADDLE_API_KEY', 'METRICS_TOKEN',
] as const

export function settingsFor(env: Record<string, unknown>): Record<string, string> {
  // LOG_DRAIN: the backend keeps its log lines for logs() below. PRELOAD_BOARD_MODEL: it loads the
  // board model as it starts, which is often before the first board (wake()).
  const out: Record<string, string> = { PORT: String(PORT), LOG_DRAIN: 'true', PRELOAD_BOARD_MODEL: 'true' }
  for (const name of SETTINGS) if (typeof env[name] === 'string' && env[name]) out[name] = env[name]
  return out
}

/** What of Cloudflare's container this uses (ctx.container). */
export interface Container {
  readonly running: boolean
  readonly images: Record<string, string>
  start(options: {
    image: string
    instance: typeof SIZE
    env: Record<string, string>
    enableInternet: boolean
  }): void
  getTcpPort(port: number): { fetch(input: Request | string, init?: RequestInit): Promise<Response> }
  setInactivityTimeout(ms: number): Promise<void>
  signal(n: number): void
  destroy(): Promise<void>
}
/** What of the Durable Object's storage this uses. */
export interface Notes {
  get(key: string): Promise<string | undefined>
  put(key: string, value: string): Promise<void>
}

/** One line of the backend's log (backend/app/logbuffer.py). */
export interface Line {
  level: string
  text: string
}

const pause = (ms: number) => new Promise((r) => setTimeout(r, ms))

export class Server {
  private ready: Promise<void> | null = null
  private up = false
  /** Lines of a container that was stopped, until logs() hands them out. */
  private kept: Line[] = []

  constructor(
    private container: Container,
    private notes: Notes,
    private env: Record<string, unknown>,
    private waitMs = 250,
  ) {}

  get running() {
    return this.container.running
  }

  /** After the Durable Object restarts, a container that kept running needs its timeout again. */
  async resume() {
    if (this.container.running) await this.container.setInactivityTimeout(IDLE_MS)
  }

  /** Which release and settings a container runs, as a hash: the settings hold keys. */
  private async release(): Promise<string> {
    const what = JSON.stringify([this.container.images.backend, SIZE, settingsFor(this.env)])
    const sum = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(what))
    return [...new Uint8Array(sum)].map((b) => b.toString(16).padStart(2, '0')).join('')
  }

  /** What the backend logged since the last call. Never starts a sleeping container. */
  async logs(): Promise<Line[]> {
    const lines = this.kept.splice(0)
    return this.up && this.container.running ? [...lines, ...(await this.collect())] : lines
  }

  private async collect(): Promise<Line[]> {
    try {
      const ask = new Request('http://backend/internal/logs', { method: 'POST', signal: AbortSignal.timeout(LOGS_LIMIT_MS) })
      const r = await this.container.getTcpPort(PORT).fetch(ask)
      if (!r.ok) throw new Error(`HTTP ${r.status}`)
      return (await r.json()) as Line[]
    } catch (e) {
      // It stopped in between, and its last lines are lost.
      return [{ level: 'WARNING', text: `LOGS_FAILED ${String(e)}` }]
    }
  }

  private async stop() {
    this.kept.push(...(await this.collect()))
    this.container.signal(SIGTERM)
    for (let t = 0; this.container.running && t < STOP_LIMIT_MS; t += this.waitMs) await pause(this.waitMs)
    if (this.container.running) await this.container.destroy()
  }

  private async boot() {
    const release = await this.release()
    // A container from before a deploy still runs the old image. Its page readings are lost, as on
    // any deploy; the app sends those pages again.
    if (this.container.running && (await this.notes.get('release')) !== release) await this.stop()
    const fresh = !this.container.running
    const t0 = Date.now()
    if (fresh) {
      await this.notes.put('release', release)
      this.container.start({
        image: this.container.images.backend,
        instance: SIZE,
        env: settingsFor(this.env),
        enableInternet: true,
      })
    }
    await this.container.setInactivityTimeout(IDLE_MS)
    for (;;) {
      try {
        const r = await this.container.getTcpPort(PORT).fetch('http://backend/api/v1/health')
        await r.body?.cancel()
        if (r.ok) break
      } catch {
        // Not listening yet.
      }
      if (!this.container.running) throw new Error('the backend stopped while starting')
      if (Date.now() - t0 > START_LIMIT_MS) throw new Error('the backend did not start in time')
      await pause(this.waitMs)
    }
    if (fresh) console.log(`BACKEND_STARTED ms=${Date.now() - t0}`)
  }

  private started(): Promise<void> {
    // It stopped since it was ready: idle, crashed or moved by Cloudflare.
    if (this.up && !this.container.running) {
      this.up = false
      this.ready = null
    }
    // Requests that come while it starts wait for the same start.
    this.ready ??= this.boot().then(
      () => {
        this.up = true
      },
      (e: unknown) => {
        this.ready = null
        throw e
      },
    )
    return this.ready
  }

  /** Starts it ahead of the first request that needs it. */
  async wake(): Promise<void> {
    try {
      await this.started()
    } catch (e) {
      console.error(`BACKEND_FAILED wake: ${String(e)}`)
    }
  }

  async fetch(req: Request): Promise<Response> {
    try {
      await this.started()
      const url = new URL(req.url)
      const inside = new Request(`http://backend${url.pathname}${url.search}`, req)
      // Rate limits and logs need the reader's address; a header a browser sent doesn't count.
      const ip = req.headers.get('CF-Connecting-IP')
      if (ip) inside.headers.set('X-Forwarded-For', ip)
      else inside.headers.delete('X-Forwarded-For')
      return await this.container.getTcpPort(PORT).fetch(inside)
    } catch (e) {
      console.error(`BACKEND_FAILED ${req.method} ${new URL(req.url).pathname}: ${String(e)}`)
      return problem(503, 'UNAVAILABLE', 'The server is not available right now. Please try again in a minute.')
    }
  }
}
