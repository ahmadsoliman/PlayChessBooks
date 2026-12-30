// SPDX-License-Identifier: GPL-3.0-or-later
// The public pages for new readers: famous games, openings, classic books and lists of them.
// Rendered in the browser and, at build time, to static HTML (src/prerender.tsx).
import '@lichess-org/chessground/assets/chessground.base.css'
import '@lichess-org/chessground/assets/chessground.cburnett.css'
import '../../styles/board.css'
import { BOOK_LISTS, BOOKS, bookBySlug, type Book, type BookList } from '../../content/books'
import { freeBookBySlug, freeBookLessons } from '../../content/freeBooks'
import { gameFens } from '../../content/gameLesson'
import { GAMES, gameBySlug, numbered, type FamousGame } from '../../content/games'
import { OPENINGS, openingBySlug, type Opening } from '../../content/openings'
import { INDEX_META, bookMeta, gameMeta, listMeta, openingMeta } from '../../content/meta'
import { MiniBoard } from '../MiniBoard'
import { Link } from '../TopBar'
import { CARD, ContentShell, Crumbs, OwnBooksOffer, PRIMARY, SECONDARY } from './ContentShell'

const LEVEL: Record<string, string> = {
  beginner: 'Beginners',
  club: 'Club players',
  advanced: 'Advanced',
}

export function Board({ fen, label }: { fen: string; label: string }) {
  return (
    <figure className="mx-auto w-full max-w-[22rem]">
      <div className="overflow-hidden rounded-xl shadow-lift" role="img" aria-label={label}>
        <MiniBoard fen={fen} />
      </div>
      <figcaption className="mt-2 text-center text-sm text-ink-soft">{label}</figcaption>
    </figure>
  )
}

/** The page title block with breadcrumbs. */
export function Title({
  trail,
  title,
  lead,
}: {
  trail: [string, string][]
  title: string
  lead: string
}) {
  return (
    <header>
      <Crumbs trail={trail} />
      <h1 className="mt-3 font-book text-4xl font-semibold tracking-tight sm:text-5xl">{title}</h1>
      <p className="mt-4 max-w-prose text-lg leading-relaxed text-ink-soft">{lead}</p>
    </header>
  )
}

// ---- Famous games --------------------------------------------------------------------------

export function GameCard({ game }: { game: FamousGame }) {
  return (
    <Link to={`/games/${game.slug}`} className={CARD}>
      <p className="text-sm text-ink-soft">
        {game.white} – {game.black}, {game.year}
      </p>
      <h3 className="mt-1 font-book text-xl font-semibold">{game.name}</h3>
      <p className="mt-2 text-sm leading-relaxed text-ink-soft">{game.summary}</p>
    </Link>
  )
}

export function GamesIndexPage() {
  return (
    <ContentShell head={INDEX_META.games}>
      <Title
        trail={[
          ['/', 'Home'],
          ['/games', 'Famous games'],
        ]}
        title="Famous chess games, move by move"
        lead="The classics every player should know, with short notes in plain words. Open one and guess each move before it is played. No account needed."
      />
      <div className="mt-10 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {GAMES.map((g) => (
          <GameCard key={g.slug} game={g} />
        ))}
      </div>
      <OwnBooksOffer />
    </ContentShell>
  )
}

export function GamePage({ slug }: { slug: string }) {
  const game = gameBySlug(slug)
  if (!game) return <Missing what="game" back="/games" />
  const fens = gameFens(game)
  const opening = openingBySlug(game.opening)
  const plies = game.moves.split(' ')
  const keyLabel = `After ${Math.ceil(game.keyPly / 2)}${game.keyPly % 2 ? '.' : '...'} ${plies[game.keyPly - 1]}`
  return (
    <ContentShell head={gameMeta(game.slug)!}>
      <div className="grid items-start gap-10 lg:grid-cols-[minmax(0,1fr)_22rem]">
        <div>
          <Title
            trail={[
              ['/', 'Home'],
              ['/games', 'Famous games'],
              [`/games/${game.slug}`, game.name],
            ]}
            title={game.name}
            lead={`${game.white} – ${game.black}, ${game.event}, ${game.year}. ${game.result}${ending(game)}`}
          />
          <div className="mt-6 flex flex-wrap gap-3">
            <Link to={`/games/${game.slug}/play?mode=study`} className={PRIMARY}>
              Play through it: guess the moves
            </Link>
            {opening && (
              <Link to={`/openings/${opening.slug}`} className={SECONDARY}>
                {opening.name}
              </Link>
            )}
          </div>
          <div className="mt-8 max-w-prose space-y-4 leading-relaxed text-ink-soft">
            {game.story.map((p) => (
              <p key={p.slice(0, 24)}>{p}</p>
            ))}
          </div>
        </div>
        <Board fen={fens[game.keyPly]} label={keyLabel} />
      </div>

      <section className="mt-12 max-w-3xl">
        <h2 className="font-book text-2xl font-semibold">The moves, with our notes</h2>
        <ol className="mt-4 space-y-3">
          {plies.map((san, i) => {
            const ply = i + 1
            const note = game.notes[ply]
            if (!note) return null
            return (
              <li key={ply} className="grid grid-cols-[5.5rem_1fr] gap-3">
                <span className="font-semibold text-ink">
                  {Math.ceil(ply / 2)}
                  {ply % 2 ? '. ' : '... '}
                  {san}
                </span>
                <span className="leading-relaxed text-ink-soft">{note}</span>
              </li>
            )
          })}
        </ol>
        <details className="mt-6 rounded-xl border border-line-soft p-4">
          <summary className="cursor-pointer font-medium">The whole game</summary>
          <p className="mt-3 font-mono text-sm leading-relaxed text-ink-soft">
            {numbered(game.moves)} {game.result}
            {ending(game)}
          </p>
        </details>
      </section>

      <OwnBooksOffer />
    </ContentShell>
  )
}

/** ", Black resigned" when a game didn't end in mate. */
function ending(game: FamousGame): string {
  if (!game.endedBy) return ''
  const loser = game.result === '1-0' ? 'Black' : 'White'
  return game.endedBy === 'time' ? `, ${loser} lost on time` : `, ${loser} resigned`
}

// ---- Openings ------------------------------------------------------------------------------

export function OpeningsIndexPage() {
  return (
    <ContentShell head={INDEX_META.openings}>
      <Title
        trail={[
          ['/', 'Home'],
          ['/openings', 'Openings'],
        ]}
        title="Chess openings, explained through famous games"
        lead="What each opening is trying to do, what can go wrong, and a classic game that shows it."
      />
      <div className="mt-10 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {OPENINGS.map((o) => (
          <Link key={o.slug} to={`/openings/${o.slug}`} className={CARD}>
            <p className="font-mono text-sm text-ink-soft">{numbered(o.moves)}</p>
            <h3 className="mt-1 font-book text-xl font-semibold">{o.name}</h3>
            <p className="mt-2 text-sm leading-relaxed text-ink-soft">{o.summary}</p>
          </Link>
        ))}
      </div>
      <OwnBooksOffer />
    </ContentShell>
  )
}

function openingFen(o: Opening): string {
  const plies = o.moves.split(' ').length
  return gameFens({ ...gameBySlug(o.game)!, moves: o.moves })[plies]
}

export function OpeningPage({ slug }: { slug: string }) {
  const o = openingBySlug(slug)
  if (!o) return <Missing what="opening" back="/openings" />
  const game = gameBySlug(o.game)
  return (
    <ContentShell head={openingMeta(o.slug)!}>
      <div className="grid items-start gap-10 lg:grid-cols-[minmax(0,1fr)_22rem]">
        <div>
          <Title
            trail={[
              ['/', 'Home'],
              ['/openings', 'Openings'],
              [`/openings/${o.slug}`, o.name],
            ]}
            title={o.name}
            lead={o.summary}
          />
          <p className="mt-4 font-mono text-ink">{numbered(o.moves)}</p>
          <div className="mt-6 max-w-prose space-y-4 leading-relaxed text-ink-soft">
            {o.ideas.map((p) => (
              <p key={p.slice(0, 24)}>{p}</p>
            ))}
          </div>
          <h2 className="mt-8 font-book text-2xl font-semibold">Things to watch</h2>
          <ul className="mt-3 max-w-prose list-disc space-y-2 pl-5 leading-relaxed text-ink-soft">
            {o.tips.map((t) => (
              <li key={t}>{t}</li>
            ))}
          </ul>
        </div>
        <Board fen={openingFen(o)} label={`The ${o.name} after ${numbered(o.moves)}`} />
      </div>
      {game && (
        <section className="mt-12">
          <h2 className="font-book text-2xl font-semibold">See it in a famous game</h2>
          <div className="mt-4 grid gap-4 sm:grid-cols-2">
            <GameCard game={game} />
          </div>
        </section>
      )}
      {o.books && (
        <section className="mt-12">
          <h2 className="font-book text-2xl font-semibold">In the classic books</h2>
          <ul className="mt-4 grid gap-4 sm:grid-cols-2">
            {o.books.map(({ slug, note }) => {
              const b = bookBySlug(slug)!
              const free = freeBookBySlug(slug)
              return (
                <li key={slug} className="rounded-2xl border border-line bg-surface p-5">
                  <Link
                    to={free ? `/free-books/${free.slug}` : `/chess-books/${b.slug}`}
                    className="font-book text-xl font-semibold text-link underline"
                  >
                    {b.title}
                  </Link>
                  <p className="mt-1 text-sm text-ink-soft">{b.author}</p>
                  <p className="mt-2 text-sm leading-relaxed text-ink-soft">{note}</p>
                  {free && (
                    <p className="mt-2 text-sm font-medium">Free to read on PlayChessBooks.</p>
                  )}
                </li>
              )
            })}
          </ul>
        </section>
      )}
      <OwnBooksOffer />
    </ContentShell>
  )
}

// ---- Classic books -------------------------------------------------------------------------

export function BookCard({ book }: { book: Book }) {
  return (
    <Link to={`/chess-books/${book.slug}`} className={CARD}>
      <p className="text-sm text-ink-soft">
        {book.author}, {book.year}
      </p>
      <h3 className="mt-1 font-book text-xl font-semibold">{book.title}</h3>
      <p className="mt-2 text-sm leading-relaxed text-ink-soft">{book.summary}</p>
      <p className="mt-3 text-xs font-medium tracking-wide text-ink-faint uppercase">
        {book.levels.map((l) => LEVEL[l]).join(' · ')}
      </p>
    </Link>
  )
}

export function BooksIndexPage() {
  return (
    <ContentShell head={INDEX_META.books}>
      <Title
        trail={[
          ['/', 'Home'],
          ['/chess-books', 'Classic chess books'],
        ]}
        title="Classic chess books, and who they are for"
        lead="Short guides to the books strong players keep recommending: what each one teaches and whether it fits you. Already own one? Turn it into lessons you can play through."
      />
      <div className="mt-6 flex flex-wrap gap-2">
        <Link to="/quiz" className={PRIMARY}>
          Which book fits your style?
        </Link>
        <Link to="/free-books" className={SECONDARY}>
          Free books to play through
        </Link>
        {BOOK_LISTS.map((l) => (
          <Link key={l.slug} to={`/best-chess-books/${l.slug}`} className={SECONDARY}>
            {l.title.replace('The best classic ', 'Best ')}
          </Link>
        ))}
      </div>
      <div className="mt-10 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {BOOKS.map((b) => (
          <BookCard key={b.slug} book={b} />
        ))}
      </div>
      <OwnBooksOffer />
    </ContentShell>
  )
}

export function BookPage({ slug }: { slug: string }) {
  const book = bookBySlug(slug)
  if (!book) return <Missing what="book" back="/chess-books" />
  const game = gameBySlug(book.game)
  const free = freeBookBySlug(book.slug)
  return (
    <ContentShell head={bookMeta(book.slug)!}>
      <Title
        trail={[
          ['/', 'Home'],
          ['/chess-books', 'Classic chess books'],
          [`/chess-books/${book.slug}`, book.title],
        ]}
        title={book.title}
        lead={`${book.author}, first published ${book.yearNote ? `${book.yearNote} ` : ''}${book.year}. ${book.summary}`}
      />
      <div className="mt-8 grid items-start gap-10 lg:grid-cols-[minmax(0,1fr)_20rem]">
        <div className="max-w-prose space-y-4 leading-relaxed text-ink-soft">
          {book.about.map((p) => (
            <p key={p.slice(0, 24)}>{p}</p>
          ))}
          <h2 className="pt-4 font-book text-2xl font-semibold text-ink">What you learn</h2>
          <ul className="list-disc space-y-2 pl-5">
            {book.teaches.map((t) => (
              <li key={t}>{t}</li>
            ))}
          </ul>
          <h2 className="pt-4 font-book text-2xl font-semibold text-ink">Who it is for</h2>
          <p>{book.forWho}</p>
          <h2 className="pt-4 font-book text-2xl font-semibold text-ink">What it won’t do</h2>
          <p>{book.notFor}</p>
        </div>
        <aside className="space-y-6 rounded-2xl border border-line bg-surface p-5">
          {free && (
            <div>
              <h2 className="font-book text-lg font-semibold">Read it here, free</h2>
              <p className="mt-2 text-sm leading-relaxed text-ink-soft">
                Its copyright has ended, so the whole book is here as {freeBookLessons(free).length}{' '}
                lessons on a board. The first {free.free.length} are open to everyone, the rest with
                a free account.
              </p>
              <Link to={`/free-books/${free.slug}`} className={`${PRIMARY} mt-4 w-full`}>
                Open the book
              </Link>
            </div>
          )}
          <div>
            <h2 className="font-book text-lg font-semibold">Own a copy?</h2>
            <p className="mt-2 text-sm leading-relaxed text-ink-soft">
              Photograph its pages or open your PDF in PlayChessBooks, and every diagram becomes a
              board you can play on, with the author’s moves and variations. Free to start, no card.
            </p>
            <Link
              to="/signup?next=%2Flibrary"
              className={`${free ? SECONDARY : PRIMARY} mt-4 w-full`}
            >
              Start free
            </Link>
          </div>
        </aside>
      </div>
      {game && (
        <section className="mt-12">
          <h2 className="font-book text-2xl font-semibold">Warm up with a famous game</h2>
          <div className="mt-4 grid gap-4 sm:grid-cols-2">
            <GameCard game={game} />
          </div>
        </section>
      )}
      <OwnBooksOffer />
    </ContentShell>
  )
}

export function BestBooksPage({ slug }: { slug: string }) {
  const list: BookList | null = BOOK_LISTS.find((l) => l.slug === slug) ?? null
  if (!list) return <Missing what="list" back="/chess-books" />
  return (
    <ContentShell head={listMeta(list.slug)!}>
      <Title
        trail={[
          ['/', 'Home'],
          ['/chess-books', 'Classic chess books'],
          [`/best-chess-books/${list.slug}`, list.title],
        ]}
        title={list.title}
        lead={list.intro}
      />
      <ol className="mt-10 space-y-4">
        {list.books.map((s, i) => {
          const b = bookBySlug(s)!
          return (
            <li key={s} className="grid grid-cols-[2.5rem_1fr] items-start gap-3">
              <span className="pt-5 text-center font-book text-2xl font-semibold text-ink-faint">
                {i + 1}
              </span>
              <BookCard book={b} />
            </li>
          )
        })}
      </ol>
      <p className="mt-8">
        Not sure?{' '}
        <Link to="/quiz" className="font-semibold text-link underline">
          Take the 1-minute quiz
        </Link>
        .
      </p>
      <OwnBooksOffer />
    </ContentShell>
  )
}

export function Missing({ what, back }: { what: string; back: string }) {
  return (
    <ContentShell head={{ title: 'Not found | PlayChessBooks', noindex: true }}>
      <p className="text-lg">We couldn’t find that {what}.</p>
      <Link to={back} className="mt-4 inline-block text-link underline">
        See them all
      </Link>
    </ContentShell>
  )
}
