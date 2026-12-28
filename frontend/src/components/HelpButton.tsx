// SPDX-License-Identifier: GPL-3.0-or-later
import { useShortcutsSheet } from '../store/shortcutsSheet'

/** The "?" in a screen's header: opens its sheet with the keys, tips and the tour. */
export function HelpButton({ label }: { label: string }) {
  return (
    <button
      type="button"
      onClick={() => useShortcutsSheet.getState().setOpen(true)}
      aria-label={label}
      title={label}
      data-tour="help"
      className="flex h-10 w-10 items-center justify-center rounded-full text-base font-semibold sm:h-9 sm:w-9 text-ink-soft hover:bg-hover hover:text-ink"
    >
      <span
        aria-hidden="true"
        className="flex h-6 w-6 items-center justify-center rounded-full border-[1.5px] border-current text-sm leading-none"
      >
        ?
      </span>
    </button>
  )
}
