// SPDX-License-Identifier: GPL-3.0-or-later
// A lesson's address, and where its back button goes. The library is the default; a lesson
// opened from a book's page carries that page in `?back=`, so a reload, the browser's own Back
// and the move review keep it.

/** A "back" link target that is safe to put in the URL: a path in this app. */
export function safeBack(back: string | null | undefined): string | null {
  return back && back.startsWith('/') && !back.startsWith('//') ? back : null
}

/** Where the open lesson's back button goes, when it isn't the default. */
export const lessonBack = () => safeBack(new URLSearchParams(window.location.search).get('back'))

export function lessonPath(
  id: string,
  {
    mode,
    back,
    review,
    node,
  }: { mode?: string; back?: string | null; review?: boolean; node?: string } = {},
): string {
  const q = new URLSearchParams()
  if (mode) q.set('mode', mode)
  if (node) q.set('node', node)
  const to = safeBack(back)
  if (to) q.set('back', to)
  const query = q.toString()
  return `/lesson/${encodeURIComponent(id)}${review ? '/review' : ''}${query ? `?${query}` : ''}`
}
