// SPDX-License-Identifier: GPL-3.0-or-later
// Makes the link-preview pictures of the content pages (1200×630 PNG) into public/share/, from
// src/content via the prerender build. Run after changing content, then commit the pictures:
//   npm run prerender && npm run share-images
// Needs Playwright's Chromium (PW_CHROME_PATH to use another Chrome).
import { readFileSync, mkdirSync } from 'node:fs'
import { chromium } from '@playwright/test'
import { shareCards } from '../build/prerender/prerender.mjs'

const OUT = 'public/share'
const icon = `data:image/webp;base64,${readFileSync('public/brand/logo-light.webp').toString('base64')}`
const pieces = readFileSync(
  'node_modules/@lichess-org/chessground/assets/chessground.cburnett.css',
  'utf8',
)
const NAMES = { p: 'pawn', n: 'knight', b: 'bishop', r: 'rook', q: 'queen', k: 'king' }

function board(fen) {
  const rows = fen.split(' ')[0].split('/')
  let cells = ''
  rows.forEach((row, r) => {
    let f = 0
    for (const ch of row) {
      if (/\d/.test(ch)) {
        for (let i = 0; i < +ch; i++, f++) cells += `<i class="${(r + f) % 2 ? 'd' : 'l'}"></i>`
      } else {
        const color = ch === ch.toUpperCase() ? 'white' : 'black'
        cells += `<i class="${(r + f) % 2 ? 'd' : 'l'}"><piece class="${NAMES[ch.toLowerCase()]} ${color}"></piece></i>`
        f++
      }
    }
  })
  return `<div class="cg-wrap board">${cells}</div>`
}

const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;')

function html(card) {
  return `<!doctype html><html><head><meta charset="utf-8"><style>
${pieces}
* { margin: 0; box-sizing: border-box; }
body { width: 1200px; height: 630px; background: #eceff5; color: #17213b;
  font-family: Georgia, 'Times New Roman', serif; display: flex; padding: 64px; gap: 56px; }
.text { flex: 1; display: flex; flex-direction: column; }
.kicker { font: 600 24px system-ui, sans-serif; letter-spacing: .06em; text-transform: uppercase; color: #4a5778; }
h1 { margin-top: 20px; font-size: ${card.title.length > 28 ? 64 : 76}px; line-height: 1.02; letter-spacing: -.02em; }
.sub { margin-top: 22px; font: 30px/1.35 system-ui, sans-serif; color: #4a5778; }
.brand { margin-top: auto; font: 700 30px Georgia, serif; display: flex; align-items: center; gap: 14px; }
.brand img { width: 66px; height: 48px; object-fit: contain; }
.board { width: 502px; height: 502px; display: grid; grid-template-columns: repeat(8, 1fr);
  border-radius: 18px; overflow: hidden; box-shadow: 0 18px 40px rgba(23,33,59,.18); }
.board i { position: relative; } .l { background: #e7ebf3; } .d { background: #92a5c4; }
.board piece { position: absolute; inset: 0; background-size: cover; }
.cover { width: 400px; height: 502px; border-radius: 12px; background: #17213b; color: #eceff5;
  padding: 44px 36px; display: flex; flex-direction: column; box-shadow: 0 18px 40px rgba(23,33,59,.25); }
.cover h2 { font-size: 48px; line-height: 1.08; }
.cover p { margin-top: auto; font: 26px system-ui, sans-serif; color: #c8d0e2; }
</style></head><body>
<div class="text"><p class="kicker">${esc(card.kicker)}</p><h1>${esc(card.title)}</h1>
<p class="sub">${esc(card.subtitle)}</p>
<p class="brand"><img src="${icon}" alt="">PlayChessBooks</p></div>
${card.fen ? board(card.fen) : `<div class="cover"><h2>${esc(card.coverTitle ?? card.title)}</h2><p>${esc(card.coverAuthor ?? '')}</p></div>`}
</body></html>`
}

mkdirSync(OUT, { recursive: true })
const browser = await chromium.launch(
  process.env.PW_CHROME_PATH ? { executablePath: process.env.PW_CHROME_PATH } : {},
)
const page = await browser.newPage({ viewport: { width: 1200, height: 630 } })
for (const card of shareCards()) {
  await page.setContent(html(card))
  await page.screenshot({ path: `${OUT}/${card.file}`, type: 'png' })
}
await browser.close()
console.log(`share-images: ${shareCards().length} pictures in ${OUT}`)
