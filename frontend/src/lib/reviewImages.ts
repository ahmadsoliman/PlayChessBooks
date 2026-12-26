// SPDX-License-Identifier: GPL-3.0-or-later
// The page images of a lesson just read, for the move review (components/review): to show, and
// to read once more ("Read the text again"). They live in memory only: after a reload the review
// shows the text without them.
let kept: { lessonId: string; images: Blob[]; urls: string[]; reread: boolean } | null = null

export function setReviewImages(lessonId: string, images: Blob[]) {
  kept?.urls.forEach((u) => URL.revokeObjectURL(u))
  kept = { lessonId, images, urls: images.map((b) => URL.createObjectURL(b)), reread: false }
}

export const reviewImages = (lessonId: string): string[] =>
  kept?.lessonId === lessonId ? kept.urls : []

/** The images to read again; none once that was done (the server also allows it only once). */
export const rereadImages = (lessonId: string): Blob[] =>
  kept?.lessonId === lessonId && !kept.reread ? kept.images : []

export function setReread(lessonId: string) {
  if (kept?.lessonId === lessonId) kept.reread = true
}
