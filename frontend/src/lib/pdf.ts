// SPDX-License-Identifier: GPL-3.0-or-later
// PDF books in the browser with pdf.js (Apache-2.0), PRD §24. The file never leaves the
// device: only a page image (to find lessons) and a lesson crop (to read it) are sent.
import type { PDFDocumentProxy, PDFPageProxy } from 'pdfjs-dist'
import type { PageBox, PageText, TextRun } from './api'
import { eraseBoard, labelRuns } from './boardLabels'
import { lineTop } from './titles'

type PdfJs = typeof import('pdfjs-dist')
let lib: Promise<PdfJs> | null = null

/** pdf.js is large, so it is loaded the first time a book is opened. The legacy build
 * also runs on older Safari (PRD §18: iOS 17). */
export function loadPdfJs(): Promise<PdfJs> {
  lib ??= (async () => {
    const [pdfjs, worker] = await Promise.all([
      import('pdfjs-dist/legacy/build/pdf.mjs') as Promise<PdfJs>,
      import('pdfjs-dist/legacy/build/pdf.worker.min.mjs?url'),
    ])
    pdfjs.GlobalWorkerOptions.workerSrc = worker.default
    return pdfjs
  })()
  return lib
}

export class PasswordNeeded extends Error {
  wrong: boolean
  constructor(wrong: boolean) {
    super(wrong ? 'That password is not right.' : 'This PDF needs a password.')
    this.wrong = wrong
  }
}

export interface OpenBook {
  doc: PDFDocumentProxy
  fingerprint: string
  title: string
  pageCount: number
}

export async function openPdf(data: Blob, name: string, password?: string): Promise<OpenBook> {
  const pdfjs = await loadPdfJs()
  const task = pdfjs.getDocument({
    data: new Uint8Array(await data.arrayBuffer()),
    password,
    fontExtraProperties: true, // keeps font names, which say what is bold or a figurine
    wasmUrl: '/pdfjs/wasm/',
    standardFontDataUrl: '/pdfjs/standard_fonts/',
    cMapUrl: '/pdfjs/cmaps/',
    iccUrl: '/pdfjs/iccs/',
  })
  let doc: PDFDocumentProxy
  try {
    doc = await task.promise
  } catch (e) {
    const err = e as { name?: string; code?: number }
    if (err.name === 'PasswordException') throw new PasswordNeeded(err.code === 2)
    throw new Error('This file could not be opened as a PDF.')
  }
  const meta = await doc.getMetadata().catch(() => null)
  const info = (meta?.info ?? {}) as { Title?: string }
  const title = info.Title?.trim() || name.replace(/\.pdf$/i, '')
  return { doc, fingerprint: doc.fingerprints[0] ?? name, title, pageCount: doc.numPages }
}

/** Draw a page into a canvas at `width` CSS pixels (sharp on high-density screens). */
export async function drawPage(page: PDFPageProxy, canvas: HTMLCanvasElement, width: number) {
  const base = page.getViewport({ scale: 1 })
  const ratio = Math.min(window.devicePixelRatio || 1, 2)
  const viewport = page.getViewport({ scale: (width / base.width) * ratio })
  canvas.width = Math.floor(viewport.width)
  canvas.height = Math.floor(viewport.height)
  await page.render({ canvas, viewport }).promise
}

/** On a page that is only a picture: the top of the line of print at a point, in page fractions,
 * from the page as it is drawn on screen. */
export function printTop(canvas: HTMLCanvasElement, { x, y }: { x: number; y: number }): number {
  const { width: w, height: h } = canvas
  const left = Math.floor(Math.max(0, x - 0.15) * w)
  const top = Math.floor(Math.max(0, y - 0.06) * h)
  const across = Math.min(w - left, Math.ceil(0.3 * w))
  const down = Math.min(h - top, Math.ceil(0.1 * h))
  const ctx = canvas.getContext('2d')
  if (!ctx || across <= 0 || down <= 0) return y
  const { data } = ctx.getImageData(left, top, across, down)
  const ink = Array.from({ length: down }, (_, row) => {
    let dark = 0
    for (let i = 4 * row * across; i < 4 * (row + 1) * across; i += 4)
      if (data[i] + data[i + 1] + data[i + 2] < 384) dark++
    return dark > 0.01 * across ? dark : 0
  })
  return (top + lineTop(ink, y * h - top)) / h
}

async function pageCanvas(page: PDFPageProxy, longSide: number) {
  const base = page.getViewport({ scale: 1 })
  const viewport = page.getViewport({ scale: longSide / Math.max(base.width, base.height) })
  const canvas = document.createElement('canvas')
  canvas.width = Math.floor(viewport.width)
  canvas.height = Math.floor(viewport.height)
  await page.render({ canvas, viewport }).promise
  return canvas
}

const toJpeg = (canvas: HTMLCanvasElement, quality: number) =>
  new Promise<Blob>((resolve, reject) =>
    canvas.toBlob(
      (b) => (b ? resolve(b) : reject(new Error('Could not draw the page.'))),
      'image/jpeg',
      quality,
    ),
  )

/** The page as the server sees it to find lessons: ~1600 px on its long side. */
export async function pageImage(page: PDFPageProxy, longSide = 1600): Promise<Blob> {
  const canvas = await pageCanvas(page, longSide)
  const blob = await toJpeg(canvas, 0.8)
  canvas.width = canvas.height = 0
  return blob
}

/** A part of a lesson region: a box on one page. */
export interface RegionPart {
  page: number
  box: PageBox
}

/**
 * The region cut out at reading resolution (PRD §24.4): one image per part, so text that
 * goes on in the next column or on the next page is read at full size, not shrunk into one
 * tall stack (docs/split-lessons.md). The first image holds the diagram. `blank`: boards left
 * white with the letters and numbers around them, such as the diagrams inside a game that is
 * read from move 1.
 */
export async function cropRegion(
  doc: PDFDocumentProxy,
  parts: RegionPart[],
  blank: RegionPart[] = [],
  maxSide = 2500,
): Promise<Blob[]> {
  const out: Blob[] = []
  // A long lesson's parts are packed a little tighter: they are sent together, and the server
  // takes 32 MB at most.
  const quality = parts.length > 6 ? 0.85 : 0.92
  for (const part of parts) {
    const white = blank.filter((b) => b.page === part.page).map((b) => b.box)
    out.push(await cropPart(doc, part, white, maxSide, quality))
  }
  return out
}

/** Take the board at `box` (page fractions) off a page, with the letters and numbers around it. */
function whiteOut(paint: CanvasRenderingContext2D, [bx0, by0, bx1, by1]: PageBox) {
  const { width: w, height: h } = paint.canvas
  // The board with room for the labels around it.
  const [mx, my] = [((bx1 - bx0) * w * 1.5) / 8, ((by1 - by0) * h * 1.5) / 8]
  const [left, top] = [Math.max(0, Math.floor(bx0 * w - mx)), Math.max(0, Math.floor(by0 * h - my))]
  const across = Math.min(w, Math.ceil(bx1 * w + mx)) - left
  const down = Math.min(h, Math.ceil(by1 * h + my)) - top
  if (across <= 0 || down <= 0) return
  const part = paint.getImageData(left, top, across, down)
  eraseBoard(part, [bx0 * w - left, by0 * h - top, bx1 * w - left, by1 * h - top], 0.004 * h)
  paint.putImageData(part, left, top)
}

/** One box of a page at about `maxSide` px wide, at most ~300 dpi, long side ≤ `maxSide`. */
async function cropPart(
  doc: PDFDocumentProxy,
  part: RegionPart,
  white: PageBox[],
  maxSide: number,
  quality: number,
) {
  const page = await doc.getPage(part.page)
  const base = page.getViewport({ scale: 1 })
  const [x0, y0, x1, y1] = part.box
  const scale = Math.min(maxSide / ((x1 - x0) * base.width), 300 / 72)
  const full = await pageCanvas(page, Math.max(base.width, base.height) * scale)
  const paint = full.getContext('2d', { willReadFrequently: white.length > 0 })
  if (paint) for (const box of white) whiteOut(paint, box)
  const sx = x0 * full.width
  const sy = y0 * full.height
  const w = Math.max(1, Math.round((x1 - x0) * full.width))
  const h = Math.max(1, Math.round((y1 - y0) * full.height))
  // Keep the long side within maxSide, like a photo (MAX_SIDE).
  const k = Math.min(1, maxSide / Math.max(w, h))
  const crop = document.createElement('canvas')
  crop.width = Math.round(w * k)
  crop.height = Math.round(h * k)
  const ctx = crop.getContext('2d')!
  ctx.fillStyle = 'white'
  ctx.fillRect(0, 0, crop.width, crop.height)
  ctx.drawImage(full, sx, sy, w, h, 0, 0, crop.width, crop.height)
  full.width = full.height = 0
  const blob = await toJpeg(crop, quality)
  crop.width = crop.height = 0
  return blob
}

/** One run of the page's own text, in page fractions (0..1). */
export interface PageRun {
  text: string
  x0: number
  y0: number
  x1: number
  y1: number
  size: number // font height as a fraction of the page height
  font: string
  bold: boolean
  /** pdf.js's own name for the font: the same on every page while the book is open. */
  fontId?: string
}

const BOLD = /bold|black|heavy|semibold|demi/i

/** The page's text layer. Empty for scanned pages (or an OCR layer, which we don't trust
 * for moves; see `looksScanned`). Without `fonts` it is quicker, for looking through a whole
 * book: the fonts' real names, and so most of the bold, are not known then. */
export async function pageText(page: PDFPageProxy, fonts = true): Promise<PageRun[]> {
  const pdfjs = await loadPdfJs()
  const viewport = page.getViewport({ scale: 1 })
  const content = await page.getTextContent()
  // Font objects (with their real names) exist once the page's operators are loaded.
  if (fonts) await page.getOperatorList().catch(() => null)
  const runs: PageRun[] = []
  for (const item of content.items) {
    if (!('str' in item) || !item.str) continue
    const tx = pdfjs.Util.transform(viewport.transform, item.transform)
    const height = Math.hypot(tx[2], tx[3])
    if (!height) continue
    const x0 = tx[4]
    const y1 = tx[5]
    const width = item.width * viewport.scale
    let font = content.styles[item.fontName]?.fontFamily ?? ''
    let bold = false
    try {
      if (fonts && page.commonObjs.has(item.fontName)) {
        const f = page.commonObjs.get(item.fontName) as {
          name?: string
          bold?: boolean
          black?: boolean
        }
        font = f.name ?? font
        bold = Boolean(f.bold || f.black)
      }
    } catch {
      // A font pdf.js could not load: fall back to the family name.
    }
    bold ||= BOLD.test(font)
    runs.push({
      text: item.str,
      x0: x0 / viewport.width,
      y0: (y1 - height) / viewport.height,
      x1: (x0 + width) / viewport.width,
      y1: y1 / viewport.height,
      size: height / viewport.height,
      font,
      bold,
      fontId: item.fontName,
    })
  }
  return runs
}

/** Text the server can use to find headings and move numbers on a page (PRD §24.8). */
export const forDetection = (runs: PageRun[]): PageText[] =>
  runs.map(({ text, x0, y0, x1, y1, size, bold }) => ({ text, x0, y0, x1, y1, size, bold }))

const centre = (r: PageRun) => [(r.x0 + r.x1) / 2, (r.y0 + r.y1) / 2] as const
const inside = (r: PageRun, [x0, y0, x1, y1]: PageBox) => {
  const [cx, cy] = centre(r)
  return cx >= x0 && cx < x1 && cy >= y0 && cy < y1
}

/** A page's text with its size in PDF points. */
export interface PageTextLayer {
  runs: PageRun[]
  width: number
  height: number
}

export async function pageTextLayer(page: PDFPageProxy, fonts = true): Promise<PageTextLayer> {
  const { width, height } = page.getViewport({ scale: 1 })
  return { runs: await pageText(page, fonts), width, height }
}

/**
 * The region's own text for reading (PRD §24.5): runs inside its parts, without what sits
 * beside or above the bottom of the diagram (label, side marker), in PDF points so x and y
 * share one unit. `boardBox` is null for a border the user drew. `blank`: diagrams inside the
 * game, whose text is left out, with the letters and numbers printed around them.
 */
export function regionText(
  pages: Map<number, PageTextLayer>,
  parts: RegionPart[],
  boardBox: PageBox | null,
  blank: RegionPart[] = [],
): TextRun[] {
  const out: TextRun[] = []
  parts.forEach((part, i) => {
    const layer = pages.get(part.page)
    if (!layer) return
    const { width: w, height: h } = layer
    const boards = blank.filter((b) => b.page === part.page).map((b) => b.box)
    const labels = boards.map((box) => labelRuns(layer.runs, box))
    for (const r of layer.runs) {
      if (!inside(r, part.box)) continue
      if (boards.some((box) => inside(r, box)) || labels.some((l) => l.has(r))) continue
      if (i === 0 && boardBox && centre(r)[1] < boardBox[3]) continue
      out.push({
        text: r.text,
        x0: r.x0 * w,
        y0: r.y0 * h,
        x1: r.x1 * w,
        y1: r.y1 * h,
        size: r.size * h,
        bold: r.bold,
        font: r.font,
        part: i,
      })
    }
  })
  return out
}

/** A page whose text layer is too thin to be the real text (a scan, maybe with an OCR
 * layer of a few words) is read with OCR instead. */
export const looksScanned = (runs: PageRun[]) =>
  runs.reduce((n, r) => n + r.text.trim().length, 0) < 40

/** The side to move printed with a diagram: "Black to move" at the end of its caption, or a
 * lone "W" or "B" level with the board's top half, left or right of it (PRD §4). */
export function sideFromText(layer: PageTextLayer | undefined, board: PageBox | null) {
  if (!layer || !board) return undefined
  return sideFromCaption(layer, board) ?? sideFromMarker(layer, board)
}

const CAPTION_SIDE =
  /\b(white|black),?\s+to\s+(?:move|play)(?:\s+and\s+(?:win|draw|mate)s?(?:\s+in\s+\w+)?)?\s*[.:]?\s*$/i
const MAX_CAPTION = 250 // characters, as in the backend's text/caption.py

/** The first lines under the board, up to the one that ends with whose move it is. */
function sideFromCaption(layer: PageTextLayer, [bx0, , bx1, by1]: PageBox) {
  const width = bx1 - bx0
  const under = layer.runs
    .filter((r) => {
      const [cx, cy] = centre(r)
      return r.text.trim() && cy >= by1 && cx > bx0 - width && cx < bx1 + width
    })
    .sort((a, b) => centre(a)[1] - centre(b)[1])
  const lines: PageRun[][] = []
  for (const r of under) {
    const last = lines.at(-1)
    if (last && centre(r)[1] - centre(last[0])[1] < 0.5 * r.size) last.push(r)
    else if (lines.length < 4) lines.push([r])
    else break
  }
  let caption = ''
  for (const line of lines) {
    line.sort((a, b) => a.x0 - b.x0)
    const text = line.map((r) => r.text).join('')
    if (/^(?:abcdefgh|hgfedcba)$/.test(text.replace(/\s/g, ''))) continue
    caption = `${caption} ${text}`
    if (caption.length > MAX_CAPTION) return undefined
    const side = CAPTION_SIDE.exec(caption)?.[1].toLowerCase()
    if (side) return side === 'white' ? ('w' as const) : ('b' as const)
  }
  return undefined
}

function sideFromMarker(layer: PageTextLayer, [bx0, by0, bx1, by1]: PageBox) {
  for (const r of layer.runs) {
    const t = r.text.trim()
    if (t !== 'W' && t !== 'B') continue
    const [cx, cy] = centre(r)
    const beside = cx < bx0 || cx > bx1
    if (
      beside &&
      cy >= by0 &&
      cy <= by0 + (by1 - by0) / 2 &&
      Math.abs(cx - (cx < bx0 ? bx0 : bx1)) < 0.15
    )
      return t === 'W' ? ('w' as const) : ('b' as const)
  }
  return undefined
}
