// SPDX-License-Identifier: GPL-3.0-or-later
// /book: open a PDF book; /book/:id: the book viewer (PRD §24.2).
import { useEffect, useState } from 'react'
import { isPdf, useFileDrop } from '../../hooks/useFileDrop'
import {
  bookByFingerprint,
  bookFile,
  createBook,
  deviceCopy,
  findBook,
  keepFile,
  openBooks,
  saveDeviceCopy,
  type Book,
} from '../../lib/books'
import { SAVED_PDFS } from '../../lib/billing'
import { MAX_BOOK_FILE } from '../../lib/cloudRepo'
import { libraryPdf } from '../../lib/freeLibrary'
import { openPdf, PasswordNeeded } from '../../lib/pdf'
import { navigate } from '../../lib/router'
import { Link, TopBar } from '../TopBar'
import { BookViewer } from './BookViewer'
import { OpenSteps } from './OpenSteps'

const MAX_PDF_MB = 500

const mb = (bytes: number) => (bytes / 1024 / 1024).toFixed(1)

/** Steps shown while a book opens, in order. */
type Phase = 'download' | 'open' | 'library' | 'upload'

/** Open a PDF: a book seen before (same fingerprint) is reopened with what was found. */
async function openFile(
  file: File,
  password?: string,
  expect?: Book,
  onPhase?: (phase: Phase, detail?: string) => void,
): Promise<Book> {
  if (file.size > MAX_PDF_MB * 1024 * 1024)
    throw new Error(`This PDF is larger than ${MAX_PDF_MB} MB.`)
  onPhase?.('open')
  const open = await openPdf(file, file.name, password)
  if (expect && !expect.shared && expect.fingerprint !== open.fingerprint)
    throw new Error(`This is not “${expect.title}”. Choose the same PDF as before.`)
  onPhase?.('library', `${open.pageCount} ${open.pageCount === 1 ? 'page' : 'pages'}`)
  const book =
    expect ?? (await bookByFingerprint(open.fingerprint)) ?? (await createBook(open, file.size))
  openBooks.set(book.id, { ...open, file })
  return book
}

/** Keep the PDF in the user's account, so the book opens without choosing it again. */
async function keepInAccount(
  book: Book,
  file: File,
  again = false,
  onProgress?: (share: number) => void,
): Promise<Book> {
  if ((book.keepFile && !again) || file.size > MAX_BOOK_FILE) return book
  try {
    await keepFile(book.id, file, onProgress)
    return { ...book, keepFile: true }
  } catch (e) {
    // The book still opens; "Keep this PDF" in its Book menu can try again.
    console.warn('Could not keep the PDF in the account', e)
    return book
  }
}

function PdfPicker({
  title,
  hint,
  onOpen,
  expect,
  keepAgain = false,
}: {
  title: string
  hint: string
  onOpen: (book: Book) => void
  expect?: Book
  /** The kept PDF could not be loaded: keeping it uploads it again. */
  keepAgain?: boolean
}) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [locked, setLocked] = useState<{ file: File; wrong: boolean } | null>(null)
  const [password, setPassword] = useState('')
  const [keep, setKeep] = useState(true)
  const [progress, setProgress] = useState<{
    phase: Phase
    pages?: string
    size: number
    upload: boolean
    share?: number
  } | null>(null)

  const open = async (file: File, pw?: string) => {
    setBusy(true)
    setError(null)
    // Uploading is a step only when the PDF will be kept (and is small enough to keep).
    const upload = keep && file.size <= MAX_BOOK_FILE
    setProgress({ phase: 'open', size: file.size, upload })
    try {
      let book = await openFile(file, pw, expect, (phase, pages) =>
        setProgress((p) => p && { ...p, phase, pages: pages ?? p.pages }),
      )
      // Next time the book opens on this device without downloading or choosing it.
      void saveDeviceCopy(book.id, file)
      if (keep) {
        if (upload && (!book.keepFile || keepAgain))
          setProgress((p) => p && { ...p, phase: 'upload', share: 0 })
        book = await keepInAccount(book, file, keepAgain, (share) =>
          setProgress((p) => p && { ...p, share }),
        )
      }
      onOpen(book)
    } catch (e) {
      if (e instanceof PasswordNeeded) setLocked({ file, wrong: e.wrong })
      else setError(e instanceof Error ? e.message : 'This file could not be opened.')
    } finally {
      setBusy(false)
      setProgress(null)
    }
  }
  const { over, dropProps, onInputChange } = useFileDrop((f) => void open(f), {
    accept: isPdf,
    onReject: () => setError('That file is not a PDF.'),
  })

  return (
    <main className="mx-auto max-w-2xl px-4 pt-6 pb-10 sm:px-5">
      <h1 className="font-book text-3xl font-semibold tracking-tight">{title}</h1>
      <p className="mt-1 text-ink-soft">{hint}</p>
      <label
        data-testid="pdf-drop"
        aria-busy={busy}
        {...dropProps}
        className={`mt-4 flex cursor-pointer flex-col items-center gap-3 rounded-2xl border-2 border-dashed p-8 text-center transition-colors has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-ink ${
          over ? 'border-ink bg-marker/20' : 'border-line bg-surface'
        }`}
      >
        {progress ? (
          <OpenSteps
            current={progress.phase}
            steps={[
              { id: 'open', label: 'Opening the PDF', detail: progress.pages },
              { id: 'library', label: 'Adding the book to your library' },
              ...(progress.upload
                ? [
                    {
                      id: 'upload',
                      label: 'Uploading the PDF to your account',
                      share: progress.share,
                      detail:
                        progress.share !== undefined
                          ? `${mb(progress.share * progress.size)} of ${mb(progress.size)} MB`
                          : `${mb(progress.size)} MB`,
                    },
                  ]
                : []),
              { id: 'pages', label: 'Showing the pages and looking for lessons' },
            ]}
          />
        ) : (
          <>
            <span className="font-book text-lg font-semibold">Drop a PDF here, or choose one</span>
            <span className="text-sm text-ink-soft">
              The PDF stays on this device unless you choose to keep it in your account. Pages you
              look at are sent to find their lessons, and the lessons you pick are sent to be read.
              The server deletes them right after.
            </span>
          </>
        )}
        <input
          type="file"
          accept="application/pdf,.pdf"
          aria-label="PDF book"
          className="sr-only"
          disabled={busy}
          onChange={onInputChange}
        />
      </label>
      <label className="mt-3 flex items-start gap-2 text-sm">
        <input
          type="checkbox"
          checked={keep}
          disabled={busy}
          onChange={(e) => setKeep(e.target.checked)}
          className="mt-1"
        />
        <span>
          Keep this PDF in my account (up to {MAX_BOOK_FILE / 1024 / 1024} MB), so the book opens on
          any device without choosing it again
        </span>
      </label>
      <p data-testid="saved-pdfs-hint" className="mt-2 text-sm text-ink-soft">
        Your account saves the PDFs of your latest {SAVED_PDFS} books. Every book and all its
        lessons stay in your library, and you can open an older book any time by choosing its PDF
        again.
      </p>
      {locked && (
        <form
          className="mt-4 flex flex-wrap items-end gap-2"
          onSubmit={(e) => {
            e.preventDefault()
            void open(locked.file, password)
          }}
        >
          <label className="flex flex-col text-sm">
            {locked.wrong ? 'That password is not right. Try again' : 'This PDF needs a password'}
            <input
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="mt-1 rounded-lg border border-line bg-surface px-2 py-1.5"
              autoFocus
            />
          </label>
          <button className="rounded-full bg-primary px-4 py-2 font-semibold text-on-primary">
            Open
          </button>
        </form>
      )}
      {error && (
        <p
          role="alert"
          className="mt-3 rounded-xl border-l-4 border-red-500 bg-surface px-3 py-2 text-red-800"
        >
          {error}
        </p>
      )}
      <p className="mt-6 text-xs text-ink-faint">
        Books in DRM formats (Kindle, Adobe Digital Editions) can't be opened. Only open PDFs you
        bought or may use, for your own study. A scan of a whole printed book isn't allowed (see the{' '}
        <Link to="/terms">terms</Link>).
      </p>
    </main>
  )
}

export function BookScreen({ id }: { id: string | null }) {
  const [book, setBook] = useState<Book | null | 'missing'>(null)
  const [ready, setReady] = useState(() => Boolean(id && openBooks.has(id)))
  // The book says its PDF is kept, but it could not be loaded from the account.
  const [keptMissing, setKeptMissing] = useState(false)
  // One of the site's free books, whose PDF did not come from the server; `tries` asks again.
  const [failed, setFailed] = useState<string | null>(null)
  const [tries, setTries] = useState(0)
  // Loading the kept PDF from the account: which step, and how far the download got.
  // `here`: the PDF came from this device, so there was no download step.
  const [fetching, setFetching] = useState<{ phase: Phase; share?: number; here?: boolean } | null>(
    null,
  )

  useEffect(() => {
    if (!id) return
    let live = true
    void (async () => {
      const b = await findBook(id)
      if (!live) return
      if (!b) return setBook('missing')
      setBook(b)
      if (openBooks.has(id)) return setReady(true)
      // A PDF on this device opens straight away. Otherwise a PDF the user kept in their
      // account is downloaded (once: it stays on the device). Books whose PDF is neither here
      // nor kept ask for the file.
      const here = await deviceCopy(id)
      if (!live) return
      if (!here && !b.keepFile && !b.shared) return
      let file = here
      if (!file) {
        setFetching({ phase: 'download' })
        const onProgress = (share: number) => {
          if (live) setFetching({ phase: 'download', share })
        }
        try {
          file = b.shared ? await libraryPdf(b.shared, onProgress) : await bookFile(id, onProgress)
        } catch (e) {
          if (!live) return
          setFetching(null)
          return setFailed(e instanceof Error ? e.message : 'This book can’t be loaded right now.')
        }
        if (!live) return
        // (The account's own copy is put on the device by the library, lib/offlineRepo.ts.)
        if (b.shared) void saveDeviceCopy(id, file!)
        if (!file) {
          setFetching(null)
          return setKeptMissing(true)
        }
      }
      try {
        await openFile(
          new File([file], `${b.title}.pdf`, { type: 'application/pdf' }),
          undefined,
          b,
          (phase) => live && setFetching({ phase, here: Boolean(here) }),
        )
        if (live) setReady(true)
      } catch {
        // fall through to asking for the file
        if (live && b.shared) setFailed('This PDF could not be opened.')
        else if (live) setKeptMissing(b.keepFile)
      } finally {
        if (live) setFetching(null)
      }
    })()
    return () => {
      live = false
    }
  }, [id, tries])

  if (!id)
    return (
      <div className="min-h-dvh bg-canvas text-ink">
        <TopBar />
        <PdfPicker
          title="Open a PDF book"
          hint="Every lesson on its pages, a diagram with the moves and notes below it, gets a border. Pick one to turn it into a lesson."
          onOpen={(b) => navigate(`/book/${encodeURIComponent(b.id)}?page=${b.lastPage}`)}
        />
      </div>
    )
  if (book === 'missing')
    return (
      <div className="min-h-dvh bg-canvas p-8 text-center text-ink">
        <p className="text-lg">This book is not in your library.</p>
        <Link to="/book" className="mt-4 inline-block underline">
          Open a PDF book
        </Link>
      </div>
    )
  if (!book) return null
  if (fetching && !ready)
    return (
      <div className="min-h-dvh bg-canvas text-ink">
        <TopBar />
        <main className="mx-auto max-w-2xl px-4 pt-6 pb-10 sm:px-5">
          <h1 className="font-book text-3xl font-semibold tracking-tight">{book.title}</h1>
          <div
            aria-busy
            className="mt-4 flex flex-col items-center rounded-2xl border border-line bg-surface p-8"
          >
            <OpenSteps
              current={fetching.phase}
              steps={[
                ...(fetching.here
                  ? []
                  : [
                      {
                        id: 'download',
                        label: book.shared
                          ? 'Getting the PDF'
                          : 'Getting the PDF from your account',
                        share: fetching.share,
                        detail: book.fileSize
                          ? fetching.share !== undefined
                            ? `${mb(fetching.share * book.fileSize)} of ${mb(book.fileSize)} MB`
                            : `${mb(book.fileSize)} MB`
                          : undefined,
                      },
                    ]),
                { id: 'open', label: 'Opening the PDF' },
                { id: 'library', label: 'Showing the pages' },
              ]}
            />
          </div>
        </main>
      </div>
    )
  if (!ready && book.shared)
    return failed ? (
      <div className="min-h-dvh bg-canvas p-8 text-center text-ink">
        <p role="alert" className="text-lg">
          {failed}
        </p>
        <button
          className="mt-4 rounded-full bg-primary px-4 py-2 font-semibold text-on-primary"
          onClick={() => {
            setFailed(null)
            setTries((n) => n + 1)
          }}
        >
          Try again
        </button>
        <p className="mt-4">
          <Link to={`/free-books/${book.shared}`} className="underline">
            Go to its lessons
          </Link>
        </p>
      </div>
    ) : null
  if (!ready)
    return (
      <div className="min-h-dvh bg-canvas text-ink">
        <TopBar />
        <PdfPicker
          title={book.title}
          hint={
            keptMissing
              ? "The PDF kept in your account couldn't be loaded. Choose this book's PDF again to keep reading."
              : "Choose this book's PDF again to keep reading. It isn't saved in your account, but its lessons are all in your library."
          }
          expect={book}
          keepAgain={keptMissing}
          onOpen={(b) => {
            setBook(b)
            setReady(true)
          }}
        />
      </div>
    )
  return <BookViewer initial={book} />
}
