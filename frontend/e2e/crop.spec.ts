// SPDX-License-Identifier: GPL-3.0-or-later
// Cropping the photo on the import page, by touch or mouse, before it is read.
import { crc32, deflateSync } from 'node:zlib'
import { expect, test, type Page } from '@playwright/test'

/** A plain grey PNG of the given size, made here so no real book page is needed. */
function png(w: number, h: number): Buffer {
  const chunk = (type: string, data: Buffer) => {
    const len = Buffer.alloc(4)
    len.writeUInt32BE(data.length)
    const body = Buffer.concat([Buffer.from(type, 'ascii'), data])
    const crc = Buffer.alloc(4)
    crc.writeUInt32BE(crc32(body))
    return Buffer.concat([len, body, crc])
  }
  const head = Buffer.alloc(13)
  head.writeUInt32BE(w, 0)
  head.writeUInt32BE(h, 4)
  head.set([8, 2, 0, 0, 0], 8) // 8-bit RGB
  const row = Buffer.concat([Buffer.from([0]), Buffer.alloc(w * 3, 0xc8)])
  const pixels = Buffer.concat(Array.from({ length: h }, () => row))
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', head),
    chunk('IDAT', deflateSync(pixels)),
    chunk('IEND', Buffer.alloc(0)),
  ])
}

async function choose(page: Page) {
  await page.route('**/api/v1/board', (route) =>
    route.fulfill({
      json: { fen: '8/8/8/8/8/8/8/K6k w - - 0 1', lowConfidence: [], flipped: false },
    }),
  )
  await page.goto('/import')
  await page.getByLabel('Page image').setInputFiles({
    name: 'page.png',
    mimeType: 'image/png',
    buffer: png(800, 600),
  })
  const cropper = page.getByTestId('photo-cropper')
  await expect(cropper.getByAltText('Selected page')).toBeVisible()
  return cropper
}

/** Drag from the centre of `grip` by (dx, dy) of the photo's shown size. */
async function dragGrip(page: Page, grip: string, dx: number, dy: number) {
  const img = (await page.getByAltText('Selected page').boundingBox())!
  const g = (await page.getByTestId(`crop-${grip}`).boundingBox())!
  const x = g.x + g.width / 2
  const y = g.y + g.height / 2
  await page.mouse.move(x, y)
  await page.mouse.down()
  await page.mouse.move(x + dx * img.width, y + dy * img.height, { steps: 5 })
  await page.mouse.up()
}

const sentSize = (page: Page) =>
  page
    .getByRole('region', { name: 'Check the board' })
    .getByAltText('Your photo')
    .evaluate((el) => {
      const img = el as unknown as { naturalWidth: number; naturalHeight: number }
      return [img.naturalWidth, img.naturalHeight]
    })

test('the photo can be cropped to the lesson before it is read', async ({ page }) => {
  const cropper = await choose(page)
  await expect(page.getByRole('button', { name: 'Use the whole photo' })).toHaveCount(0)

  await dragGrip(page, 'nw', 0.25, 0.5)
  await dragGrip(page, 'e', -0.25, 0)
  // Within a hundredth: a drag lands on whole device pixels (3 per CSS pixel on an iPhone).
  const crop = async () => (await cropper.getAttribute('data-crop'))!.split(',').map(Number)
  const near = (want: number[]) => async () =>
    (await crop()).every((got, i) => Math.abs(got - want[i]) < 0.01)
  await expect.poll(near([0.25, 0.5, 0.75, 1])).toBe(true)

  // The arrow keys move the whole crop; it stops at the photo's edge.
  await page.getByTestId('crop-frame').focus()
  for (let i = 0; i < 3; i++) await page.keyboard.press('Shift+ArrowUp')
  await expect.poll(near([0.25, 0.35, 0.75, 0.85])).toBe(true)

  await page.getByRole('button', { name: 'Read the page' }).click()
  // Only the cropped part is sent and shown in the review.
  const [w, h] = await sentSize(page)
  expect(Math.abs(w - 400)).toBeLessThanOrEqual(8)
  expect(Math.abs(h - 300)).toBeLessThanOrEqual(8)
})

test('"Use the whole photo" undoes the crop', async ({ page }) => {
  const cropper = await choose(page)
  await dragGrip(page, 'se', -0.5, -0.5)
  await page.getByRole('button', { name: 'Use the whole photo' }).click()
  await expect(cropper).toHaveAttribute('data-crop', '0.000,0.000,1.000,1.000')
  await page.getByRole('button', { name: 'Read the page' }).click()
  expect(await sentSize(page)).toEqual([800, 600])
})
