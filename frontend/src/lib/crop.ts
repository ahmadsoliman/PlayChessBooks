// SPDX-License-Identifier: GPL-3.0-or-later
// Cropping a book page photo down to the lesson before it is read (import page).
// A crop is [x0, y0, x1, y1] as fractions of the photo, as the photo is shown (EXIF turned).

export type Crop = [number, number, number, number]

/** Which part of the crop frame is being dragged. */
export type Grip = 'move' | 'n' | 's' | 'e' | 'w' | 'nw' | 'ne' | 'sw' | 'se'

export const FULL: Crop = [0, 0, 1, 1]

/** Smallest crop side, as a fraction of the photo. */
export const MIN_SIDE = 0.08

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v))

export const isFull = (c: Crop) => c[0] <= 0.001 && c[1] <= 0.001 && c[2] >= 0.999 && c[3] >= 0.999

/** The crop after dragging `grip` by (dx, dy), kept inside the photo and not too small. */
export function dragCrop(c: Crop, grip: Grip, dx: number, dy: number, min = MIN_SIDE): Crop {
  let [x0, y0, x1, y1] = c
  if (grip === 'move') {
    const mx = clamp(dx, -x0, 1 - x1)
    const my = clamp(dy, -y0, 1 - y1)
    return [x0 + mx, y0 + my, x1 + mx, y1 + my]
  }
  if (grip.includes('w')) x0 = clamp(x0 + dx, 0, x1 - min)
  if (grip.includes('e')) x1 = clamp(x1 + dx, x0 + min, 1)
  if (grip.includes('n')) y0 = clamp(y0 + dy, 0, y1 - min)
  if (grip.includes('s')) y1 = clamp(y1 + dy, y0 + min, 1)
  return [x0, y0, x1, y1]
}

/** The crop in whole pixels of a `w` x `h` image: [sx, sy, sw, sh], at least 1 px each way. */
export function cropPixels(c: Crop, w: number, h: number): [number, number, number, number] {
  const sx = clamp(Math.round(c[0] * w), 0, w - 1)
  const sy = clamp(Math.round(c[1] * h), 0, h - 1)
  const sw = clamp(Math.round(c[2] * w) - sx, 1, w - sx)
  const sh = clamp(Math.round(c[3] * h) - sy, 1, h - sy)
  return [sx, sy, sw, sh]
}

/**
 * The part of `file` inside the crop, as a full-resolution JPEG (the upload scales it down).
 * Returns `file` itself for a full crop, or when the browser can't decode it (e.g. HEIC).
 */
export async function cropImage(file: Blob, c: Crop): Promise<Blob> {
  if (isFull(c) || typeof createImageBitmap !== 'function') return file
  let bitmap: ImageBitmap
  try {
    bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' })
  } catch {
    return file
  }
  const [sx, sy, sw, sh] = cropPixels(c, bitmap.width, bitmap.height)
  const canvas = document.createElement('canvas')
  canvas.width = sw
  canvas.height = sh
  canvas.getContext('2d')!.drawImage(bitmap, sx, sy, sw, sh, 0, 0, sw, sh)
  bitmap.close()
  return await new Promise<Blob>((resolve) =>
    canvas.toBlob((b) => resolve(b ?? file), 'image/jpeg', 0.95),
  )
}
