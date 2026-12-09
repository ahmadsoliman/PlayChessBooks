// SPDX-License-Identifier: GPL-3.0-or-later
// Stockfish in a Web Worker, spoken to over UCI. One search at a time: a new search stops
// the previous one and waits for its `bestmove`, so stale `info` lines never leak into it.
import { parseBestMove, parseInfo, type EngineLine } from './uci'

export const ENGINE_URL = `${import.meta.env.BASE_URL}engine/stockfish-19-lite-single.js`

type Listener = (line: string) => void

export class EngineWorker {
  private worker: Worker
  private listeners = new Set<Listener>()
  private ready: Promise<void>
  /** Resolves when no search is running. */
  private idle: Promise<void> = Promise.resolve()
  private searching = false
  private searchId = 0

  constructor(url = ENGINE_URL) {
    this.worker = new Worker(url)
    this.worker.onmessage = (e: MessageEvent) => {
      const line = String(e.data)
      this.listeners.forEach((l) => l(line))
    }
    this.ready = this.waitFor('uciok', () => this.send('uci')).then(() => this.isReady())
  }

  send(cmd: string) {
    this.worker.postMessage(cmd)
  }

  private waitFor(prefix: string, start: () => void): Promise<string> {
    return new Promise((resolve) => {
      const l: Listener = (line) => {
        if (line.startsWith(prefix)) {
          this.listeners.delete(l)
          resolve(line)
        }
      }
      this.listeners.add(l)
      start()
    })
  }

  private isReady() {
    return this.waitFor('readyok', () => this.send('isready')).then(() => undefined)
  }

  async setOptions(options: Record<string, string | number | boolean>) {
    await this.ready
    await this.stop()
    for (const [name, value] of Object.entries(options)) {
      this.send(`setoption name ${name} value ${value}`)
    }
    await this.isReady()
  }

  /** Stop the running search, if any, and wait until it has reported `bestmove`. */
  async stop() {
    if (this.searching) this.send('stop')
    await this.idle
  }

  /**
   * Start a search and stream its lines. Returns when the search ends (by depth, movetime
   * or a later call), with the best move.
   */
  async search(
    fen: string,
    go: string,
    onInfo?: (line: EngineLine) => void,
  ): Promise<string | null> {
    const id = ++this.searchId
    await this.ready
    await this.stop()
    if (id !== this.searchId) return null // superseded while waiting
    const whiteToMove = fen.split(' ')[1] !== 'b'
    let done!: () => void
    this.idle = new Promise((r) => (done = r))
    this.searching = true
    return new Promise((resolve) => {
      const l: Listener = (line) => {
        if (line.startsWith('bestmove')) {
          this.listeners.delete(l)
          this.searching = false
          done()
          resolve(parseBestMove(line))
          return
        }
        const info = parseInfo(line, whiteToMove)
        if (info && id === this.searchId) onInfo?.(info)
      }
      this.listeners.add(l)
      this.send(`position fen ${fen}`)
      this.send(`go ${go}`)
    })
  }

  terminate() {
    this.worker.terminate()
    this.listeners.clear()
  }
}
