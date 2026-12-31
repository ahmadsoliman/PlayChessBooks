// SPDX-License-Identifier: GPL-3.0-or-later
import { create } from 'zustand'
import { getAuth, onAuthChange } from '../lib/auth'
import {
  goalOf,
  isHidden,
  loadStudy,
  onStudyChange,
  setStudyPrefs,
  type StudyPrefs,
  type StudyRecord,
} from '../lib/study'

/** The study record on screen (lib/study.ts), and the badges the latest study earned. */
export const useStudy = create<{
  rec: StudyRecord | null
  /** Badges just earned, and the lesson that earned them, for its end card. */
  fresh: { lessonId: string; ids: string[] } | null
  reload: () => Promise<void>
  /** The goal or hiding: on screen at once, then saved (lib/study.ts). */
  changePrefs: (p: Partial<Omit<StudyPrefs, 'at'>>) => Promise<void>
  addFresh: (lessonId: string, ids: string[]) => void
}>()((set, get) => ({
  rec: null,
  fresh: null,
  reload: async () => {
    try {
      set({ rec: await loadStudy() })
    } catch {
      // keep what is on screen
    }
  },
  changePrefs: async (p) => {
    const rec = get().rec
    if (rec)
      set({
        rec: {
          ...rec,
          prefs: {
            goal: p.goal ?? goalOf(rec),
            hidden: p.hidden ?? isHidden(rec),
            at: new Date().toISOString(),
          },
        },
      })
    try {
      await setStudyPrefs(p)
    } catch {
      await get().reload()
    }
  },
  addFresh: (lessonId, ids) => {
    if (!ids.length) return
    const f = get().fresh
    set({ fresh: { lessonId, ids: [...(f?.lessonId === lessonId ? f.ids : []), ...ids] } })
  },
}))

onStudyChange((rec) => useStudy.setState({ rec }))
// Signing in brings the account's record (and moves a guest record into it); signing out
// shows this browser's guest record.
const owner = () => {
  const a = getAuth()
  return a.status === 'signedIn' ? a.account.id : a.status
}
let shown = owner()
onAuthChange(() => {
  if (owner() === shown) return
  shown = owner()
  useStudy.setState({ rec: null, fresh: null })
  if (getAuth().status !== 'loading') void useStudy.getState().reload()
})
