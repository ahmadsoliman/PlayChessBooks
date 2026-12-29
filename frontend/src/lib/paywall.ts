// SPDX-License-Identifier: GPL-3.0-or-later
// What the free account can't do (make lessons after the free ones, Study mode on other
// lessons, the coach), and the offer that opens when the reader tries: a dialog with the free
// week's checkout one tap away (components/billing/PaywallDialog.tsx). The database and the API
// refuse the same things, so these locks only keep the reader from a dead end.
import { useSyncExternalStore } from 'react'
import { useAuth } from './auth'
import {
  BILLING_ENABLED,
  coachLocked,
  currentAccess,
  lessonsLocked,
  refreshAccess,
  studyLocked,
  useAccess,
  type Access,
} from './billing'

/** What the reader tried: make a lesson, open Study, or ask the coach; or the plan as a
 * whole (from an offer on the page). */
export type PaywallReason = 'lesson' | 'study' | 'coach' | 'plan'

let reason: PaywallReason | null = null
const listeners = new Set<() => void>()
function set(next: PaywallReason | null) {
  reason = next
  listeners.forEach((fn) => fn())
}

export const openPaywall = (why: PaywallReason) => set(why)
export const closePaywall = () => set(null)

export function usePaywall(): PaywallReason | null {
  return useSyncExternalStore(
    (fn) => {
      listeners.add(fn)
      return () => listeners.delete(fn)
    },
    () => reason,
    () => reason,
  )
}

/** Lessons that are never in the library (the sample, famous games, the free books' lessons, an
 * unsaved board, a share link): open to everyone, Study mode included. Same ids as lib/unsaved.ts, written out so this
 * file doesn't load the lessons. */
const openLesson = (id: string) =>
  id === 'sample' ||
  id === 'unsaved' ||
  id === 'shared' ||
  id.startsWith('game-') ||
  id.startsWith('free-')

export interface Locks {
  /** The account's access, once known (null signed out, loading, or with billing off). */
  access: Access | null
  coach: boolean
  /** No new lessons: the free ones are used and there's no plan. */
  lessons: boolean
  /** Free lessons left to make; null with the plan (or when not known). */
  freeLeft: number | null
  study: (lessonId: string) => boolean
  /** The access is known (or billing is off): the coach may run without being asked. */
  ready: boolean
}

const NO_LOCKS: Locks = {
  access: null,
  coach: false,
  lessons: false,
  freeLeft: null,
  study: () => false,
  ready: true,
}

/** The locks for the signed-in reader. Nothing is locked while access is loading or can't be
 * read, or with billing off; signed out, the coach and lessons aren't offered at all. */
export function locksFor(access: Access | null): Locks {
  if (!access) return NO_LOCKS
  return {
    access,
    coach: coachLocked(access),
    lessons: lessonsLocked(access),
    freeLeft: access.has_access ? null : access.free_lessons_left,
    study: (id) => !openLesson(id) && studyLocked(access, id),
    ready: true,
  }
}

export function useLocks(): Locks {
  const signedIn = useAuth().status === 'signedIn'
  const access = useAccess()
  if (!BILLING_ENABLED) return NO_LOCKS
  if (signedIn && access.status === 'ready') return locksFor(access.access)
  return { ...NO_LOCKS, ready: false }
}

/** The locks as they are now, for handlers outside render. */
export function currentLocks(): Locks {
  if (!BILLING_ENABLED) return NO_LOCKS
  const a = currentAccess()
  return a ? locksFor(a) : { ...NO_LOCKS, ready: false }
}

/** For handlers outside render: may a lesson be made now? */
export const lessonsAllowed = () => !currentLocks().lessons

/** An answer from the API that the account has no plan (its access changed since it was
 * read): show the offer, and read the access again. */
export function onNoAccess(e: unknown, why: PaywallReason): boolean {
  const err = e as { code?: unknown; noAccess?: unknown } | null
  if (!(e instanceof Error) || (err?.code !== 'NO_ACCESS' && err?.noAccess !== true)) return false
  openPaywall(why)
  void refreshAccess()
  return true
}
