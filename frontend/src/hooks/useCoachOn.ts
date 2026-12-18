// SPDX-License-Identifier: GPL-3.0-or-later
import { useEffect, useState } from 'react'
import { useAuth } from '../lib/auth'
import { coachAvailable } from '../lib/coach'

/** Whether to offer the coach's buttons: signed in and the server has the coach on. */
export function useCoachOn(): boolean {
  const signedIn = useAuth().status === 'signedIn'
  const [available, setAvailable] = useState(false)
  useEffect(() => {
    if (!signedIn) return
    let live = true
    void coachAvailable().then((on) => live && setAvailable(on))
    return () => {
      live = false
    }
  }, [signedIn])
  return signedIn && available
}
