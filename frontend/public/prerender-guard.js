// SPDX-License-Identifier: GPL-3.0-or-later
// Runs right after the build's static copy of a page (scripts/prerender.mjs). The landing page's
// copy is also what every other address gets before the app starts (index.html), so it is
// removed there at once: /library must not flash the landing page. A file, not an inline
// script, so the Content-Security-Policy can allow scripts from this site only.
;(function () {
  var copy = document.getElementById('prerendered')
  if (!copy) return
  var here = location.pathname.replace(/\/+$/, '') || '/'
  if (copy.getAttribute('data-path') !== here) copy.remove()
})()
