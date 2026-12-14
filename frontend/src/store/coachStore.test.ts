// SPDX-License-Identifier: GPL-3.0-or-later
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { historyOf, replyText, threadKey, useCoach } from './coachStore'
import type { CoachReply, CoachRequest } from '../lib/coach'

const reply: CoachReply = {
  paragraphs: [
    [
      { kind: 'text', text: 'The knight heads for ' },
      {
        kind: 'line',
        from: 'after',
        moves: [{ san: 'Nd5', uci: 'c3d5', fenAfter: 'x' }],
        source: 'engine',
      },
      { kind: 'text', text: '.' },
    ],
  ],
  remaining: 12,
  dropped: 0,
}

const req: CoachRequest = {
  kind: 'why_move',
  positions: [{ id: 'after', fen: 'fen-after', label: 'after', engine: [] }],
  focus: 'after',
  bookText: [],
}

function mockFetch(body: unknown, status = 200) {
  return vi.spyOn(globalThis, 'fetch').mockResolvedValue(
    new Response(JSON.stringify(body), {
      status,
      headers: { 'Content-Type': 'application/json' },
    }),
  )
}

beforeEach(() => useCoach.getState().reset())
afterEach(() => vi.restoreAllMocks())

describe('coach store', () => {
  it('keeps a conversation per position and the questions left', async () => {
    mockFetch(reply)
    const key = threadKey('l1', 'fen')
    await useCoach.getState().ask(key, { text: 'Why Nd5?', kind: 'why_move' }, async () => req)
    const turns = useCoach.getState().threads[key]
    expect(turns.map((t) => t.role)).toEqual(['user', 'coach'])
    expect(turns[1].text).toBe('The knight heads for Nd5.')
    expect(turns[1].positions).toEqual({ after: 'fen-after' })
    expect(useCoach.getState().remaining).toBe(12)
    expect(useCoach.getState().loading).toBeNull()
  })

  it('shows the server’s error in the conversation', async () => {
    mockFetch({ error: { code: 'COACH_LIMIT', message: 'No questions left today.' } }, 429)
    const key = threadKey('l1', 'fen2')
    await useCoach.getState().ask(key, { text: 'Hi', kind: 'ask' }, async () => req)
    const last = useCoach.getState().threads[key].at(-1)!
    expect(last.error).toBe(true)
    expect(last.text).toBe('No questions left today.')
  })

  it('asks a tip once', async () => {
    const f = mockFetch(reply)
    await useCoach.getState().tip('t', async () => req)
    await useCoach.getState().tip('t', async () => req)
    expect(f).toHaveBeenCalledTimes(1)
    expect(useCoach.getState().tips.t.reply).toEqual(reply)
    useCoach.getState().hideTip('t', true)
    expect(useCoach.getState().tips.t.hidden).toBe(true)
  })

  it('keeps the settings', () => {
    useCoach.getState().setMissTips(false)
    expect(localStorage.getItem('pcb-coach:missTips')).toBe('false')
    useCoach.getState().setOpen(true)
    useCoach.getState().setEnabled(false)
    expect(useCoach.getState().open).toBe(false)
    useCoach.getState().setEnabled(true)
  })

  it('sends text-only history', () => {
    expect(
      historyOf([
        { role: 'user', text: 'a' },
        { role: 'coach', text: 'oops', error: true },
        { role: 'coach', text: replyText(reply), reply },
      ]),
    ).toEqual([
      { role: 'user', text: 'a' },
      { role: 'coach', text: 'The knight heads for Nd5.' },
    ])
  })
})
