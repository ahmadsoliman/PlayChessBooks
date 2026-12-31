// SPDX-License-Identifier: GPL-3.0-or-later
import { useEffect } from 'react'
import { useStudy } from '../store/studyStore'

/** The study record, loaded the first time it is asked for; null while it loads. */
export function useStudyRecord() {
  const rec = useStudy((s) => s.rec)
  useEffect(() => {
    if (!useStudy.getState().rec) void useStudy.getState().reload()
  }, [])
  return rec
}
