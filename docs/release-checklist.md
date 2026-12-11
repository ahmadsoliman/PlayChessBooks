# Release checklist (v1.0.0)

What is left before tagging v1.0.0. The code is feature complete; these steps need a real
phone, a real book and a person, so they are written down here instead of automated.

## 1. Real-phone pass

On an iPhone (Safari, iOS 17 or later) and an Android phone (Chrome), against a deployed
instance over HTTPS:

- [ ] Landing page loads, theme follows the phone, the sample lesson opens.
- [ ] Import with **Take a photo**: the camera opens, the crop step shows, the board review
      shows the right position, the lesson opens in Study.
- [ ] Import an existing photo from the library, including an iPhone HEIC photo sent to a
      laptop and uploaded there.
- [ ] Study: tap through moves, fork cards, Guess the move; the text is readable without
      zooming.
- [ ] Play vs computer: the engine answers within a few seconds; the game result shows.
- [ ] Add to Home Screen; the installed app opens the library; lessons are still there after
      closing and reopening it.
- [ ] Open a 300-page PDF: pages scroll smoothly, lessons get borders, one turns into a lesson.
- [ ] Copy a share link, open it on the other phone, save it to the library.
- [ ] Export a backup and import it again.

Write down anything that fails as an issue, with the phone model and browser version.

## 2. Real PDF benchmark

- [ ] Pick 2 or 3 real books (one scanned, one born-digital).
- [ ] For a few lesson regions per book, add the crop, the hand transcription, the checked
      PGN and the FEN to `fixtures-private/pages/` (see `docs/benchmarks/text-reading.md`).
- [ ] Run `bench_pages` and record the summary line in `docs/benchmarks/text-reading.md`.

## 3. Tag

When 1 and 2 are done and `main` is green:

```sh
git checkout main && git pull
# Move the "1.0.0 (unreleased)" heading in CHANGELOG.md to "1.0.0 (YYYY-MM-DD)", commit.
git tag -a v1.0.0 -m "PlayChessBooks 1.0.0"
git push origin v1.0.0
```

Then create the GitHub release from the tag with the CHANGELOG section as its notes.
