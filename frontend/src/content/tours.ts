// SPDX-License-Identifier: GPL-3.0-or-later
// The guided tours (PRD §26): their steps, and every word they and the "?" sheets' tips say.
// To add a tour to a screen: add its id and steps here, put `data-tour="name"` on what the steps
// point at, and put <Tour id="..." ready={...} /> on the screen (components/tour/Tour.tsx).

export type TourId = 'book' | 'study'

/** What a step can ask about the screen, to say only what is true there. */
export interface Look {
  /** Something marked `data-tour="name"` is on screen. */
  sees: (name: string) => boolean
  /** No mouse: there is nothing to hover, and no keyboard keys to name. */
  touch: boolean
}

export interface TourStep {
  id: string
  /** The `data-tour` names of what is lit. What isn't on screen is left out; "a|b" is b only when
   * a isn't there. */
  at: string[]
  title: string
  text: string | ((look: Look) => string)
  /** Said, in the middle of the screen, when nothing the step points at is there. A step without
   * it is left out then. */
  missing?: string
  /** Leave the page where the reader has it, instead of scrolling to what is lit. */
  still?: boolean
}

export const TOUR_TEXT = {
  name: 'Tour of this screen',
  count: (n: number, total: number) => `${n} of ${total}`,
  skip: 'Skip',
  back: 'Back',
  next: 'Next',
  done: 'Done',
  again: 'You can skip this and take the tour later: it’s under “?”.',
  start: 'Take the tour of this screen',
  more: 'Good to know',
}

const BOOK: TourStep[] = [
  {
    id: 'lessons',
    at: ['border'],
    still: true,
    title: 'Each lesson has a border',
    text: 'The app looks for lessons on every page you open and draws a border around each one. Press a border, then “Turn into a lesson”, to play through it on a board.',
    missing:
      'As you scroll, the app looks for lessons on every page and draws a border around each one it finds. Press a border, then “Turn into a lesson”, to play through it on a board.',
  },
  {
    id: 'fix',
    at: ['border-menu|border'],
    still: true,
    title: 'A border isn’t quite right?',
    text: 'The same menu fixes it. Cut it in two with “Split here”, change its size, add the part where the lesson goes on, or join it with the lesson above.',
    missing:
      'Its menu fixes that too. Press the border to cut it in two, change its size, add the part where the lesson goes on, or join it with the lesson above.',
  },
  {
    id: 'missed',
    at: ['draw'],
    title: 'A lesson has no border?',
    text: 'Press its title on the page, then “Start a border here”. Or press “Draw a border” and drag over the lesson.',
  },
  {
    id: 'around',
    at: ['page-number', 'bookmark', 'bookmarks', 'lesson-pages'],
    title: 'Find your way around',
    text: (look) =>
      look.sees('lesson-pages')
        ? 'Type a page number to go there, or pick a page with lessons from the list. The ribbon bookmarks the page you’re on. The book opens again where you left off.'
        : 'Type a page number to go there. The ribbon bookmarks the page you’re on. The book opens again where you left off.',
  },
  {
    id: 'more',
    at: ['book-menu', 'help'],
    title: 'More in these two',
    text: 'Under “Book” you can keep the PDF in your account, so it opens on any device. Under “?” are more tips, the keys and this tour.',
  },
]

const STUDY: TourStep[] = [
  {
    id: 'guess',
    at: ['board', 'guess'],
    title: 'Find the book’s next move',
    text: (look) =>
      look.sees('guess')
        ? 'The author’s text waits until you reach the move it belongs to. Look at the position and play your move on the board. Stuck? Take a hint, or let the app show the move.'
        : 'The author’s text waits until you reach the move it belongs to, so it can’t spoil what comes next. With “Guess the move” on, you find the moves yourself.',
  },
  {
    id: 'text',
    at: ['study-text'],
    title: 'The text moves the board',
    text: (look) =>
      look.touch
        ? 'The text appears here as you go. Press a move in it to see it on the board. An underlined move or square is only shown there; press the move again to play it.'
        : 'The text appears here as you go. Press a move in it to see it on the board, or rest the mouse on it for a small board. An underlined move or square is only shown there; press the move again to play it.',
  },
  {
    id: 'moves',
    at: ['moves'],
    title: 'Go through the moves',
    text: (look) =>
      look.touch
        ? 'Go back and forward here, or swipe left and right. ↳ goes into a side line, ⇅ turns the board, and ⚙︎ shows what the computer thinks.'
        : 'Go back and forward here, or with the arrow keys. ↳ goes into a side line, ⇅ turns the board, and ⚙︎ shows what the computer thinks.',
  },
  {
    id: 'options',
    at: ['study-options', 'study-options-button'],
    title: 'Study it your way',
    text: 'Turn guessing off or change sides, let the moves play by themselves, hide the side lines, or show all the text at once.',
  },
  {
    id: 'modes',
    at: ['modes', 'coach'],
    title: 'Go on from any position',
    text: (look) =>
      look.sees('coach')
        ? 'Play the position on the board against the computer, try your own moves in Explore, or ask the AI coach about it.'
        : 'Play the position on the board against the computer, or try your own moves in Explore.',
  },
  {
    id: 'more',
    at: ['lesson-menu', 'help'],
    title: 'More in these two',
    text: '“⋯” copies the moves or a link to share. Under “?” are more tips, the keys and this tour.',
  },
]

export const TOURS: Record<TourId, TourStep[]> = { book: BOOK, study: STUDY }

/** The rest of what each screen can do, on its "?" sheet: worth finding, not worth a step. */
export const TIPS: Record<TourId, string[]> = {
  book: [
    '“Just load the position” in a border’s menu opens its diagram on a board, without the text.',
    'Start a border at one title, and the app offers the same at the titles like it.',
    'A dashed border is a guess, or the rest of a lesson from an earlier page.',
    'A mark on a border says that you made its lesson, started it or finished it.',
  ],
  study: [
    'Press the name of a lesson from your library to rename it.',
    '✎ Fix move puts the right move in place of one that was misread.',
    '↺ Restart lesson goes back to the start and hides the text again.',
    'At the end you see how many moves you found, and can try the missed ones again.',
  ],
}
