// SPDX-License-Identifier: GPL-3.0-or-later
import { create } from 'zustand'
import type { TourId } from '../content/tours'

/** Which guided tour is on screen, and which one the reader asked to see again. */
export const useTour = create<{
  running: TourId | null
  asked: TourId | null
  /** "Take the tour" on the "?" sheet: shows it also when it was seen before. */
  ask: (id: TourId) => void
}>()((set) => ({ running: null, asked: null, ask: (asked) => set({ asked }) }))
