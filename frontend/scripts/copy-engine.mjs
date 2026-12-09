// SPDX-License-Identifier: GPL-3.0-or-later
// Copy the Stockfish WASM engine (GPL-3.0) from node_modules into public/engine,
// together with its license, so it is served as a separate worker file.
import { copyFileSync, mkdirSync } from 'node:fs'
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
