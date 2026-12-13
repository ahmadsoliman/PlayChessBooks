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

// A soft tap, like a wooden piece set down on a board: a very short click of noise through a
// low band-pass filter, with no pitched tone (a tone reads as a beep). Quiet on purpose.
const TAP = {
  move: { freq: 900, q: 1.2, gain: 0.2, decay: 0.045 },
  // A capture: the same tap, a little lower and fuller, then a second, softer one.
  capture: { freq: 700, q: 1, gain: 0.26, decay: 0.06 },
}

let noise: AudioBuffer | null = null

function noiseBuffer(ac: AudioContext): AudioBuffer {
  if (noise && noise.sampleRate === ac.sampleRate) return noise
  const len = Math.floor(ac.sampleRate * 0.08)
  noise = ac.createBuffer(1, len, ac.sampleRate)
  const data = noise.getChannelData(0)
  for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1
  return noise
}

function tap(ac: AudioContext, at: number, freq: number, q: number, peak: number, decay: number) {
  const src = ac.createBufferSource()
  src.buffer = noiseBuffer(ac)
  const band = ac.createBiquadFilter()
  band.type = 'bandpass'
  band.frequency.value = freq
  band.Q.value = q
  // Take the edge off: nothing sharp above a few kHz.
  const soft = ac.createBiquadFilter()
  soft.type = 'lowpass'
  soft.frequency.value = 2400
  const gain = ac.createGain()
  gain.gain.setValueAtTime(0.0001, at)
  gain.gain.exponentialRampToValueAtTime(peak, at + 0.003)
  gain.gain.exponentialRampToValueAtTime(0.0001, at + decay)
  src.connect(band).connect(soft).connect(gain).connect(ac.destination)
  src.start(at)
  src.stop(at + decay + 0.02)
}

/** A soft wooden tap; a capture is a little lower, with a second quieter tap. */
export function playMoveSound(kind: 'move' | 'capture') {
  if (!soundOn() || typeof window === 'undefined' || !('AudioContext' in window)) return
  try {
    ctx ??= new AudioContext()
    if (ctx.state === 'suspended') void ctx.resume()
    const t = ctx.currentTime + 0.005
    const s = TAP[kind]
    tap(ctx, t, s.freq, s.q, s.gain, s.decay)
    if (kind === 'capture') tap(ctx, t + 0.05, s.freq * 0.85, s.q, s.gain * 0.5, s.decay)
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
