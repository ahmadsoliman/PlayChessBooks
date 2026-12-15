// SPDX-License-Identifier: GPL-3.0-or-later
// The page images of a lesson just read, for the move review (components/review). They live
// in memory only: after a reload the review shows the text without them.
let kept: { lessonId: string; urls: string[] } | null = null

export function setReviewImages(lessonId: string, images: Blob[]) {
  kept?.urls.forEach((u) => URL.revokeObjectURL(u))
  kept = { lessonId, urls: images.map((b) => URL.createObjectURL(b)) }
}

export const reviewImages = (lessonId: string): string[] =>
  kept?.lessonId === lessonId ? kept.urls : []
