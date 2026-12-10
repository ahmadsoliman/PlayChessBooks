// SPDX-License-Identifier: GPL-3.0-or-later
// PDF books in the browser with pdf.js (Apache-2.0), PRD §24. The file never leaves the
// device: only a page image (to find lessons) and a lesson crop (to read it) are sent.
import type { PDFDocumentProxy, PDFPageProxy } from 'pdfjs-dist'
import type { PageBox, PageText, TextRun } from './api'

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

/** The region cut out at reading resolution, parts stacked top to bottom (PRD §24.4). */
export async function cropRegion(
  doc: PDFDocumentProxy,
  parts: RegionPart[],
  maxSide = 2500,
): Promise<Blob> {
  const crops: HTMLCanvasElement[] = []
  for (const part of parts) {
    const page = await doc.getPage(part.page)
    const base = page.getViewport({ scale: 1 })
    const [x0, y0, x1, y1] = part.box
    // Scale so the widest part is about `maxSide` wide, at most ~300 dpi.
    const widest = Math.max(...parts.map((p) => p.box[2] - p.box[0]))
    const scale = Math.min(maxSide / (widest * base.width), 300 / 72)
    const full = await pageCanvas(page, Math.max(base.width, base.height) * scale)
    const sx = x0 * full.width
    const sy = y0 * full.height
    const w = Math.max(1, Math.round((x1 - x0) * full.width))
    const h = Math.max(1, Math.round((y1 - y0) * full.height))
    const crop = document.createElement('canvas')
    crop.width = w
    crop.height = h
    crop.getContext('2d')!.drawImage(full, sx, sy, w, h, 0, 0, w, h)
    full.width = full.height = 0
    crops.push(crop)
  }
  const out = document.createElement('canvas')
  out.width = Math.max(...crops.map((c) => c.width))
  out.height = crops.reduce((n, c) => n + c.height, 0)
  const ctx = out.getContext('2d')!
  ctx.fillStyle = 'white'
  ctx.fillRect(0, 0, out.width, out.height)
  let y = 0
  for (const c of crops) {
    ctx.drawImage(c, 0, y)
    y += c.height
    c.width = c.height = 0
  }
  // Keep the long side within maxSide, like a photo (MAX_SIDE).
  const k = Math.min(1, maxSide / Math.max(out.width, out.height))
  let final = out
  if (k < 1) {
    final = document.createElement('canvas')
    final.width = Math.round(out.width * k)
    final.height = Math.round(out.height * k)
    final.getContext('2d')!.drawImage(out, 0, 0, final.width, final.height)
  }
  return toJpeg(final, 0.92)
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
}

const BOLD = /bold|black|heavy|semibold|demi/i

/** The page's text layer. Empty for scanned pages (or an OCR layer, which we don't trust
 * for moves; see `looksScanned`). */
export async function pageText(page: PDFPageProxy): Promise<PageRun[]> {
  const pdfjs = await loadPdfJs()
  const viewport = page.getViewport({ scale: 1 })
  const content = await page.getTextContent()
  // Font objects (with their real names) exist once the page's operators are loaded.
  await page.getOperatorList().catch(() => null)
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
      if (page.commonObjs.has(item.fontName)) {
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

export async function pageTextLayer(page: PDFPageProxy): Promise<PageTextLayer> {
  const { width, height } = page.getViewport({ scale: 1 })
  return { runs: await pageText(page), width, height }
}

/**
 * The region's own text for reading (PRD §24.5): runs inside its parts, without what sits
 * beside or above the bottom of the diagram (label, side marker), in PDF points so x and y
 * share one unit. `boardBox` is null for a border the user drew.
 */
export function regionText(
  pages: Map<number, PageTextLayer>,
  parts: RegionPart[],
  boardBox: PageBox | null,
): TextRun[] {
  const out: TextRun[] = []
  parts.forEach((part, i) => {
    const layer = pages.get(part.page)
    if (!layer) return
    const { width: w, height: h } = layer
    for (const r of layer.runs) {
      if (!inside(r, part.box)) continue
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

/** The side-to-move marker printed beside a diagram ("W" or "B", PRD §4), from the text
 * layer: a lone letter level with the board's top half, left or right of it. */
export function sideFromText(layer: PageTextLayer | undefined, board: PageBox | null) {
  if (!layer || !board) return undefined
  const [bx0, by0, bx1, by1] = board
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
