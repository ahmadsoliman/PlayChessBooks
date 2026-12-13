// SPDX-License-Identifier: GPL-3.0-or-later
// Soft move and capture sounds, made with Web Audio (no sound files to load or license).
// On by default; the choice is kept in this browser.
const KEY = 'pcb-sound'

let ctx: AudioContext | null = null
const listeners = new Set<() => void>()

export function soundOn(): boolean {
  try {
    return localStorage.getItem(KEY) !== 'off'
  } catch {
    return true
  }
}

export function setSoundOn(on: boolean) {
  try {
    localStorage.setItem(KEY, on ? 'on' : 'off')
  } catch {
    // Private mode: the choice lasts for this page only.
  }
  listeners.forEach((l) => l())
}

export function onSoundChange(l: () => void): () => void {
  listeners.add(l)
  return () => listeners.delete(l)
}

/** A short wooden "tock"; a capture is lower and a little louder. */
export function playMoveSound(kind: 'move' | 'capture') {
  if (!soundOn() || typeof window === 'undefined' || !('AudioContext' in window)) return
  try {
    ctx ??= new AudioContext()
    if (ctx.state === 'suspended') void ctx.resume()
    const t = ctx.currentTime
    const osc = ctx.createOscillator()
    const gain = ctx.createGain()
    osc.type = 'triangle'
    osc.frequency.setValueAtTime(kind === 'capture' ? 320 : 520, t)
    osc.frequency.exponentialRampToValueAtTime(kind === 'capture' ? 140 : 260, t + 0.08)
    gain.gain.setValueAtTime(0.0001, t)
    gain.gain.exponentialRampToValueAtTime(kind === 'capture' ? 0.22 : 0.14, t + 0.005)
    gain.gain.exponentialRampToValueAtTime(0.0001, t + (kind === 'capture' ? 0.16 : 0.1))
    osc.connect(gain).connect(ctx.destination)
    osc.start(t)
    osc.stop(t + 0.2)
  } catch {
    // No audio here: stay quiet.
  }
}

/** Pieces on the board part of a FEN. */
function pieceCount(fen: string): number {
  return (fen.split(' ')[0].match(/[a-z]/gi) ?? []).length
}

/** The sound for going from one position to the next: fewer pieces means a capture. */
export function moveSoundKind(before: string, after: string): 'move' | 'capture' {
  return pieceCount(after) < pieceCount(before) ? 'capture' : 'move'
}
