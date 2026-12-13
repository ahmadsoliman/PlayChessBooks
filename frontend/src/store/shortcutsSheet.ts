// SPDX-License-Identifier: GPL-3.0-or-later
import { create } from 'zustand'

/** Whether the keyboard shortcuts sheet is open. */
export const useShortcutsSheet = create<{ open: boolean; setOpen: (open: boolean) => void }>()(
  (set) => ({ open: false, setOpen: (open) => set({ open }) }),
)
