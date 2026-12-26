// SPDX-License-Identifier: GPL-3.0-or-later
import { SAVED_PDFS } from '../lib/billing'
import { Link, TopBar } from './TopBar'

const SOURCE = 'https://github.com/ahmadsoliman/PlayChessBooks'

export function AboutScreen() {
  return (
    <div className="min-h-dvh bg-canvas text-ink">
      <TopBar />
      <main className="mx-auto max-w-2xl space-y-8 px-4 pt-8 pb-12 leading-relaxed text-ink-soft sm:px-5 [&_a]:text-link [&_h1]:text-ink [&_h2]:text-ink">
        <section>
          <h1 className="font-book text-3xl font-semibold tracking-tight">About PlayChessBooks</h1>
          <p className="mt-2">
            PlayChessBooks turns a photo of a chess book page into an interactive lesson: study the
            author's lines move by move, explore your own ideas and play the position against the
            computer.
          </p>
          <p className="mt-2">
            There is no chatbot: you can't chat with an AI or type questions to one. An AI model
            reads the moves printed on your pages, and can write a short explanation of a move or
            position, based on the chess engine's analysis, when you press a button.
          </p>
        </section>
        <section>
          <h2 className="font-book text-xl font-semibold">Privacy</h2>
          <ul className="mt-2 list-disc space-y-1 pl-5">
            <li>
              You need an account to use the app. Your lessons, books, bookmarks and the PDFs you
              choose to keep are saved in your account, and only you can open them.
            </li>
            <li>
              Every book you open stays in your library with its lessons. The PDF files of your
              latest {SAVED_PDFS} books are saved: when you add another, the file uploaded longest
              ago is deleted from your account. Choose the PDF again to open that book.
            </li>
            <li>
              Photos and pages are sent to the server to be read and are deleted right after,
              whether the reading works or not. They are never stored there.
            </li>
            <li>
              To read the text, the page goes to Google Gemini (paid API, not used to train models).
              Only if Gemini can't read it does it go to LlamaParse (LlamaIndex, United States),
              which deletes the job once it is read.
            </li>
            <li>
              You can export your library or delete your account at any time. Details are in the{' '}
              <Link to="/privacy">privacy policy</Link> and the <Link to="/terms">terms</Link>.
            </li>
          </ul>
        </section>
        <section>
          <h2 className="font-book text-xl font-semibold">License and source</h2>
          <p className="mt-2">
            PlayChessBooks is free software under the{' '}
            <a className="underline" href="https://www.gnu.org/licenses/gpl-3.0.html">
              GNU General Public License v3.0 or later
            </a>
            . Source code:{' '}
            <a className="underline" href={SOURCE}>
              {SOURCE}
            </a>
            .
          </p>
        </section>
        <section>
          <h2 className="font-book text-xl font-semibold">Third-party software</h2>
          <ul className="mt-2 list-disc space-y-1 pl-5">
            <li>Stockfish chess engine (GPL-3.0), via the stockfish.js build.</li>
            <li>chessground board by Lichess (GPL-3.0) and chess.js (BSD-2-Clause).</li>
            <li>chessimg2pos board recognition model by Marco Dicio (MIT).</li>
            <li>python-chess (GPL-3.0), FastAPI, React and other open source libraries.</li>
          </ul>
        </section>
      </main>
    </div>
  )
}
