// SPDX-License-Identifier: GPL-3.0-or-later
import { useEffect, useState } from 'react'
import { useAuth } from '../lib/auth'
import { coachAvailable } from '../lib/coach'
import { repo } from '../lib/repo'

/**
 * Whether to offer the coach's buttons: signed in, the server has the coach on, and the user
 * hasn't turned it off (setting `coach:enabled`, on by default).
 */
export function useCoachOn(): boolean {
  const signedIn = useAuth().status === 'signedIn'
  const [available, setAvailable] = useState(false)
  useEffect(() => {
    if (!signedIn) return
    let live = true
    void Promise.all([
      coachAvailable(),
      Promise.resolve()
        .then(() => repo().getSetting<boolean>('coach:enabled'))
        .catch(() => undefined),
    ]).then(([on, enabled]) => live && setAvailable(on && enabled !== false))
    return () => {
      live = false
    }
  }, [signedIn])
  return signedIn && available
}
