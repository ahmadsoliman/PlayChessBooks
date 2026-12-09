// SPDX-License-Identifier: GPL-3.0-or-later
import { TopBar } from './TopBar'

const SOURCE = 'https://github.com/ahmadsoliman/PlayChessBooks'

export function AboutScreen() {
  return (
    <div className="min-h-dvh bg-stone-100 text-stone-900">
      <TopBar />
      <main className="mx-auto max-w-2xl space-y-6 p-4 leading-relaxed">
        <section>
          <h1 className="text-xl font-bold">About PlayChessBooks</h1>
          <p className="mt-2">
            PlayChessBooks turns a photo of a chess book page into an interactive lesson: study the
            author's lines move by move, explore your own ideas and play the position against the
            computer.
          </p>
        </section>
        <section>
          <h2 className="text-lg font-semibold">Privacy</h2>
          <ul className="mt-2 list-disc space-y-1 pl-5">
            <li>No account. Your lessons are stored only in this browser.</li>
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
          <h2 className="text-lg font-semibold">License and source</h2>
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
          <h2 className="text-lg font-semibold">Third-party software</h2>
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
