// SPDX-License-Identifier: GPL-3.0-or-later
import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { StartFreeLink } from './StartFreeLink'

const auth = vi.hoisted(() => ({ status: 'loading' }))
vi.mock('../lib/auth', () => ({ useAuth: () => auth }))

afterEach(cleanup)

it.each([
  ['signedOut', 'Start free', '/signup?next=%2Flibrary'],
  ['loading', 'Start free', '/signup?next=%2Flibrary'],
  ['signedIn', 'Open Library', '/library'],
])('%s: says "%s"', (status, label, to) => {
  auth.status = status
  render(<StartFreeLink className="" />)
  expect(screen.getByRole('link', { name: label }).getAttribute('href')).toBe(to)
  expect(screen.getAllByRole('link')).toHaveLength(1)
})
