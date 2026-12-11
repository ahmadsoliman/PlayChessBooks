// SPDX-License-Identifier: GPL-3.0-or-later
import { TopBar } from './TopBar'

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
        </section>
        <section>
          <h2 className="font-book text-xl font-semibold">Privacy</h2>
          <ul className="mt-2 list-disc space-y-1 pl-5">
            <li>
              You need an account to use the app. Your lessons, books, bookmarks and the PDFs you
              choose to keep are saved in your account, and only you can open them.
            </li>
            <li>
              Photos are sent to the server to be read and are deleted right after, whether the
              reading works or not. They are never stored or logged.
            </li>
            <li>
              If the server's own text reader can't read a page, the photo may be sent to Google
              Gemini (paid API, not used to train models) for a second try.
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
            <li>
              ChessQ board recognition models by Joël Seytre. Their license allows non-commercial
              use only.
            </li>
            <li>python-chess (GPL-3.0), FastAPI, React and other open source libraries.</li>
          </ul>
        </section>
      </main>
    </div>
  )
}
