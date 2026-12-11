// SPDX-License-Identifier: GPL-3.0-or-later
// Share a lesson as a link: the moves, variations and move symbols (!, ?) travel in the URL's
// #fragment, which browsers never send to a server. The author's text and the ideas drawn from
// it stay out: book text is copyrighted, and the link would publish it.
import type { Lesson, MoveNode } from '../types/lesson'
import { Chess } from 'chess.js'
import { playUci } from './position'

export const SHARED_ID = 'shared'

/** Game facts that can travel (not the author's words). */
const HEADERS = ['White', 'Black', 'Event', 'Site', 'Date', 'Round', 'Result'] as const

/** A node as [uci, nags, main line (1/0), children]. */
type Packed = [string, number[], 0 | 1, Packed[]]

interface Shared {
  v: 1
  t: string
  f: string
  h: Record<string, string>
  d: string | null
  m: Packed[]
}

const pack = (n: MoveNode): Packed => [n.uci, n.nags, n.isMainLine ? 1 : 0, n.children.map(pack)]

async function deflate(bytes: Uint8Array, mode: 'compress' | 'decompress'): Promise<Uint8Array> {
  const stream =
    mode === 'compress'
      ? new CompressionStream('deflate-raw')
      : new DecompressionStream('deflate-raw')
  const out = new Response(new Response(bytes as BodyInit).body!.pipeThrough(stream))
  return new Uint8Array(await out.arrayBuffer())
}

const toBase64Url = (bytes: Uint8Array) =>
  btoa(String.fromCharCode(...bytes))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '')

function fromBase64Url(text: string): Uint8Array {
  const b64 = text.replace(/-/g, '+').replace(/_/g, '/')
  return Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))
}

export async function encodeShare(lesson: Lesson): Promise<string> {
  const headers: Record<string, string> = {}
  for (const k of HEADERS) if (lesson.headers[k]) headers[k] = lesson.headers[k]
  const data: Shared = {
    v: 1,
    t: lesson.title,
    f: lesson.startFen,
    h: headers,
    d: lesson.source.diagramLabel,
    m: lesson.root.children.map(pack),
  }
  const json = new TextEncoder().encode(JSON.stringify(data))
  return toBase64Url(await deflate(json, 'compress'))
}

export async function shareUrl(lesson: Lesson): Promise<string> {
  return `${window.location.origin}/lesson/${SHARED_ID}#${await encodeShare(lesson)}`
}

/** The lesson in a share link, or null when the link is broken or a move is illegal. */
export async function decodeShare(fragment: string): Promise<Lesson | null> {
  let data: Shared
  try {
    const json = await deflate(fromBase64Url(fragment), 'decompress')
    data = JSON.parse(new TextDecoder().decode(json)) as Shared
  } catch {
    return null
  }
  if (data?.v !== 1 || typeof data.f !== 'string' || !Array.isArray(data.m)) return null
  try {
    new Chess(data.f) // throws on a broken position
  } catch {
    return null
  }
  let next = 1
  const build = (p: Packed, fen: string, ply: number): MoveNode | null => {
    const played = playUci(fen, p[0])
    if (!played) return null
    const children: MoveNode[] = []
    for (const c of p[3] ?? []) {
      const child = build(c, played.fen, ply + 1)
      if (!child) return null
      children.push(child)
    }
    return {
      id: `n${next++}`,
      ply,
      san: played.san,
      uci: played.uci,
      fenAfter: played.fen,
      nags: Array.isArray(p[1]) ? p[1].filter((x) => Number.isInteger(x)) : [],
      preComment: [],
      comment: [],
      annotations: [],
      children,
      isMainLine: p[2] === 1,
    }
  }
  const children: MoveNode[] = []
  for (const p of data.m) {
    const child = build(p, data.f, 1)
    if (!child) return null
    children.push(child)
  }
  return {
    schemaVersion: 1,
    id: SHARED_ID,
    groupId: null,
    title: String(data.t || 'Shared lesson').slice(0, 200),
    createdAt: new Date().toISOString(),
    source: { diagramLabel: data.d ?? null, bookStyle: 'figurine-wb', book: null },
    headers: Object.fromEntries(
      HEADERS.filter((k) => typeof data.h?.[k] === 'string').map((k) => [k, data.h[k]]),
    ),
    startFen: data.f,
    intro: [],
    readingNotes: [],
    root: {
      id: 'n0',
      ply: 0,
      san: '',
      uci: '',
      fenAfter: data.f,
      nags: [],
      preComment: [],
      comment: [],
      annotations: [],
      children,
      isMainLine: true,
    },
  }
}
