// SPDX-License-Identifier: GPL-3.0-or-later
// The content pages in the app: the same pages the build writes as static HTML, with the app's
// own header (signed-in links, theme toggle).
import type { Route } from '../../lib/router'
import { TopBar } from '../TopBar'
import {
  BestBooksPage,
  BookPage,
  BooksIndexPage,
  GamePage,
  GamesIndexPage,
  OpeningPage,
  OpeningsIndexPage,
} from './ContentPages'
import { FreeBookPage, FreeBooksPage } from './FreeBookPages'
import { HeaderSlot } from './headerSlot'
import { QuizPage, QuizResultPage } from './QuizPages'

export function ContentPage({ route }: { route: Route }) {
  switch (route.name) {
    case 'games':
      return <GamesIndexPage />
    case 'game':
      return <GamePage slug={route.slug} />
    case 'openings':
      return <OpeningsIndexPage />
    case 'opening':
      return <OpeningPage slug={route.slug} />
    case 'books':
      return <BooksIndexPage />
    case 'chessBook':
      return <BookPage slug={route.slug} />
    case 'bestBooks':
      return <BestBooksPage slug={route.slug} />
    case 'freeBooks':
      return <FreeBooksPage />
    case 'freeBook':
      return <FreeBookPage slug={route.slug} />
    case 'quiz':
      return <QuizPage />
    case 'quizResult':
      return <QuizResultPage slug={route.slug} />
    default:
      return null
  }
}

export function ContentRoute({ route }: { route: Route }) {
  return (
    <HeaderSlot.Provider value={<TopBar />}>
      <ContentPage route={route} />
    </HeaderSlot.Provider>
  )
}
