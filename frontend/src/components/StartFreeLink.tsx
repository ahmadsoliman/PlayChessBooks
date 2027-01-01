// SPDX-License-Identifier: GPL-3.0-or-later
import { useAuth } from '../lib/auth'
import { Link } from './TopBar'

/** The public pages' "Start free" button. A signed-in reader has started already: theirs opens
 * the library. Until the app knows who is reading, and in the build's static copy, it says
 * "Start free"; a signed-in reader who clicks it that early lands in the library too (App.tsx
 * sends them on from /signup). */
export function StartFreeLink({ className }: { className: string }) {
  return useAuth().status === 'signedIn' ? (
    <Link to="/library" className={className}>
      Open Library
    </Link>
  ) : (
    <Link to="/signup?next=%2Flibrary" className={className}>
      Start free
    </Link>
  )
}
