// SPDX-License-Identifier: GPL-3.0-or-later
import { beforeEach, describe, expect, it } from 'vitest'
import {
  clearPendingEmail,
  mailAppFor,
  pendingEmail,
  rememberPendingEmail,
  secondsLeft,
  waitFromError,
} from './checkEmail'

describe('pending email', () => {
  beforeEach(() => sessionStorage.clear())

  it('is kept for this tab and can be cleared', () => {
    expect(pendingEmail()).toBeNull()
    rememberPendingEmail('a@b.co', 1000)
    expect(pendingEmail()).toEqual({ email: 'a@b.co', sentAt: 1000 })
    rememberPendingEmail('a@b.co', null, true)
    expect(pendingEmail()).toEqual({ email: 'a@b.co', sentAt: null, existing: true })
    clearPendingEmail()
    expect(pendingEmail()).toBeNull()
  })

  it('ignores junk in storage', () => {
    sessionStorage.setItem('pcb-check-email', '{oops')
    expect(pendingEmail()).toBeNull()
  })
})

describe('resend wait', () => {
  it('counts down 60 seconds from the last email', () => {
    expect(secondsLeft(null)).toBe(0)
    expect(secondsLeft(0, 0)).toBe(60)
    expect(secondsLeft(0, 59_500)).toBe(1)
    expect(secondsLeft(0, 60_000)).toBe(0)
  })

  it('reads the wait out of an error', () => {
    expect(waitFromError('Please wait 42 seconds, then try again.')).toBe(42)
    expect(waitFromError('Something else')).toBeNull()
  })
})

describe('mailAppFor', () => {
  it('opens Gmail on a search for our email, spam included, in the right account', () => {
    const app = mailAppFor('Reader@Gmail.com')!
    expect(app.name).toBe('Gmail')
    expect(app.url).toContain('authuser=Reader%40Gmail.com')
    expect(app.url).toContain('#search/from%3Aplaychessbooks.site+in%3Aanywhere')
  })

  it('knows the other big webmails', () => {
    expect(mailAppFor('x@hotmail.co.uk')?.name).toBe('Outlook')
    expect(mailAppFor('x@outlook.com')?.name).toBe('Outlook')
    expect(mailAppFor('x@yahoo.com')?.name).toBe('Yahoo Mail')
    expect(mailAppFor('x@icloud.com')?.name).toBe('iCloud Mail')
    expect(mailAppFor('x@proton.me')?.name).toBe('Proton Mail')
  })

  it('offers nothing for other addresses', () => {
    expect(mailAppFor('x@company.example')).toBeNull()
    expect(mailAppFor('not-an-email')).toBeNull()
  })
})
