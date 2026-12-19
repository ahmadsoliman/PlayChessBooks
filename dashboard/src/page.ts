// SPDX-License-Identifier: GPL-3.0-or-later
// The dashboard page: page.html with the viewer's email and a per-response script nonce.
import html from './page.html'

const escape = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`)

export function page(email: string, nonce: string): string {
  return html.replaceAll('{{NONCE}}', nonce).replace('{{EMAIL}}', escape(email))
}
