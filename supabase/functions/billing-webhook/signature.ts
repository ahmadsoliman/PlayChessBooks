// SPDX-License-Identifier: GPL-3.0-or-later
// Paddle's webhook signature: the Paddle-Signature header is "ts=<unix seconds>;h1=<hex>",
// where h1 is HMAC-SHA256 over "<ts>:<raw body>" with the destination's secret key. During a
// secret rotation the header can carry more than one h1.

const MAX_AGE_S = 300

function parse(header: string): { ts: string | null; h1: string[] } {
  let ts: string | null = null
  const h1: string[] = []
  for (const part of header.split(';')) {
    const [k, v] = part.split('=', 2).map((s) => s.trim())
    if (k === 'ts' && v) ts = v
    if (k === 'h1' && v) h1.push(v.toLowerCase())
  }
  return { ts, h1 }
}

async function hmacHex(secret: string, message: string): Promise<string> {
  const enc = new TextEncoder()
  const key = await crypto.subtle.importKey(
    'raw',
    enc.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  )
  const sig = new Uint8Array(await crypto.subtle.sign('HMAC', key, enc.encode(message)))
  return Array.from(sig, (b) => b.toString(16).padStart(2, '0')).join('')
}

function sameText(a: string, b: string): boolean {
  if (a.length !== b.length) return false
  let diff = 0
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i)
  return diff === 0
}

/** True when `header` signs `body` with `secret`, made within the last five minutes. */
export async function verifyPaddleSignature(
  body: string,
  header: string | null,
  secret: string,
  nowS: number = Math.floor(Date.now() / 1000),
): Promise<boolean> {
  if (!header || !secret) return false
  const { ts, h1 } = parse(header)
  if (!ts || !/^\d+$/.test(ts) || h1.length === 0) return false
  if (Math.abs(nowS - Number(ts)) > MAX_AGE_S) return false
  const expected = await hmacHex(secret, `${ts}:${body}`)
  return h1.some((h) => sameText(h, expected))
}

/** True when any of `secrets` (blank ones skipped) signs `body`: the sandbox and the live
 * destination each have their own key. */
export async function verifyAny(
  body: string,
  header: string | null,
  secrets: string[],
  nowS?: number,
): Promise<boolean> {
  for (const secret of secrets.map((s) => s.trim()).filter(Boolean)) {
    if (await verifyPaddleSignature(body, header, secret, nowS)) return true
  }
  return false
}

/** For tests: the header Paddle would send. */
export async function signForTest(body: string, secret: string, ts: number): Promise<string> {
  return `ts=${ts};h1=${await hmacHex(secret, `${ts}:${body}`)}`
}
