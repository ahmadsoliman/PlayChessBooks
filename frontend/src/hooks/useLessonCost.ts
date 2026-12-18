// SPDX-License-Identifier: GPL-3.0-or-later
import { useLocks } from '../lib/paywall'

/** What making a lesson costs this account (components/billing/LessonCost.tsx). */
export interface LessonCost {
  /** The free lessons are used and there's no plan: the button opens the offer. */
  locked: boolean
  /** Free lessons left to make; null with the plan or when not known. */
  left: number | null
}

export function useLessonCost(): LessonCost {
  const locks = useLocks()
  return { locked: locks.lessons, left: locks.freeLeft }
}
