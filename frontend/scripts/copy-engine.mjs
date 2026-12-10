// SPDX-License-Identifier: GPL-3.0-or-later
// Copy the Stockfish WASM engine (GPL-3.0) from node_modules into public/engine,
// together with its license, so it is served as a separate worker file.
import { copyFileSync, cpSync, mkdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const src = join(root, 'node_modules', 'stockfish')
const dst = join(root, 'public', 'engine')
mkdirSync(dst, { recursive: true })
for (const f of ['stockfish-19-lite-single.js', 'stockfish-19-lite-single.wasm']) {
  copyFileSync(join(src, 'bin', f), join(dst, f))
}
copyFileSync(join(src, 'Copying.txt'), join(dst, 'Copying.txt'))
console.log('engine copied to public/engine')

// pdf.js (Apache-2.0) helpers for the PDF book viewer (PRD §24): image decoders for scanned
// books (JPEG 2000, JBIG2), colour profiles, and fonts for PDFs that don't embed theirs.
// Loaded only when a book is opened; kept out of the service worker's precache.
const pdfSrc = join(root, 'node_modules', 'pdfjs-dist')
const pdfDst = join(root, 'public', 'pdfjs')
for (const dir of ['wasm', 'standard_fonts', 'cmaps', 'iccs']) {
  cpSync(join(pdfSrc, dir), join(pdfDst, dir), { recursive: true })
}
copyFileSync(join(pdfSrc, 'LICENSE'), join(pdfDst, 'LICENSE'))
console.log('pdf.js data copied to public/pdfjs')
