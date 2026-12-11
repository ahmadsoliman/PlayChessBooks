// SPDX-License-Identifier: GPL-3.0-or-later
// Set the theme before the first paint so a dark page never flashes light. A file, not an
// inline script, so the Content-Security-Policy can allow scripts from this site only.
try {
  var t = localStorage.getItem('pcb-theme')
  if (t !== 'light' && t !== 'dark')
    t = matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'
  document.documentElement.dataset.theme = t
} catch (e) {}
