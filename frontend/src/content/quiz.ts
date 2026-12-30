// SPDX-License-Identifier: GPL-3.0-or-later
// "Which classic chess book fits your style?": six quick questions, each answer giving points to
// books (src/content/books.ts). No sign-up; the result has its own page to share.
//
// How it decides, so that the result can say why:
// - The level answer is a gate: a book is only suggested to players its levels include
//   ("Not sure" lets every book through).
// - "What costs you games" and "How you like to learn" carry the most points; the other questions
//   only break ties.
// - The result page lists the answers that gave the winner most of its points, says so when the
//   runner-up was close, and shows the next two books with what sets them apart.
import { BOOKS, type Level } from './books'

export interface QuizOption {
  label: string
  /** Points per book slug. */
  points: Record<string, number>
  /** On the level question: the books whose levels include this one. Left out: any book. */
  level?: Level
}

export interface QuizQuestion {
  id: string
  question: string
  /** A short help line under the question. */
  hint?: string
  options: QuizOption[]
}

const FUND = 'chess-fundamentals'
const SYSTEM = 'my-system'
const MANUAL = 'laskers-manual-of-chess'
const MODERN = 'modern-ideas-in-chess'
const LOGICAL = 'logical-chess-move-by-move'
const ATTACK = 'the-art-of-attack-in-chess'
const FISCHER = 'bobby-fischer-teaches-chess'
const SILMAN = 'silmans-complete-endgame-course'
const KOTOV = 'think-like-a-grandmaster'
const CAREER = 'my-chess-career'

export const QUIZ: QuizQuestion[] = [
  {
    id: 'level',
    question: 'How would you describe your chess today?',
    hint: 'Ratings differ from one site to another, so go by how your games feel.',
    options: [
      {
        label: 'I know the rules but still lose pieces to simple tricks',
        points: { [FISCHER]: 1, [LOGICAL]: 1 },
        level: 'beginner',
      },
      {
        label: 'I play often, online or in a club, and win my share',
        points: {},
        level: 'club',
      },
      {
        label: 'I’m a strong club or tournament player',
        points: {},
        level: 'advanced',
      },
      { label: 'Not sure', points: {} },
    ],
  },
  {
    id: 'lose',
    question: 'What costs you the most games?',
    options: [
      { label: 'I miss tactics, or get mated', points: { [FISCHER]: 4, [MANUAL]: 2, [ATTACK]: 1 } },
      {
        label: 'I don’t know what to do after the opening',
        points: { [LOGICAL]: 4, [SYSTEM]: 2, [FUND]: 1, [CAREER]: 1 },
      },
      { label: 'I mess up won endgames', points: { [SILMAN]: 4, [FUND]: 2 } },
      {
        label: 'I think for ages, then blunder when time runs short',
        points: { [KOTOV]: 4, [MANUAL]: 1, [FUND]: 1 },
      },
      { label: 'My attacks run out of steam', points: { [ATTACK]: 4, [MODERN]: 1 } },
      { label: 'Not sure', points: {} },
    ],
  },
  {
    id: 'learn',
    question: 'How do you like to learn?',
    options: [
      { label: 'Solving positions myself', points: { [FISCHER]: 3, [SILMAN]: 2, [KOTOV]: 1 } },
      { label: 'Whole games, every move explained', points: { [LOGICAL]: 3, [CAREER]: 2 } },
      {
        label: 'Short rules I can use at the board',
        points: { [FUND]: 3, [MANUAL]: 1, [SILMAN]: 1 },
      },
      { label: 'Big ideas, with names', points: { [SYSTEM]: 3, [KOTOV]: 1 } },
      {
        label: 'Stories about the players and their time',
        points: { [MODERN]: 3, [CAREER]: 2 },
      },
      { label: 'Not sure', points: {} },
    ],
  },
  {
    id: 'win',
    question: 'Your favourite way to win a game?',
    options: [
      { label: 'A direct attack on the king', points: { [ATTACK]: 2, [FISCHER]: 1 } },
      { label: 'Slowly squeezing the opponent', points: { [SYSTEM]: 2 } },
      {
        label: 'Trading down into a won endgame',
        points: { [FUND]: 1, [SILMAN]: 1, [CAREER]: 1 },
      },
      { label: 'Outlasting them in a messy fight', points: { [MANUAL]: 2, [KOTOV]: 1 } },
      { label: 'Any win will do', points: {} },
    ],
  },
  {
    id: 'hero',
    question: 'Whose games would you most like to play through?',
    options: [
      {
        label: 'Morphy or Anderssen: brilliant sacrifices',
        points: { [MODERN]: 2, [ATTACK]: 1 },
      },
      { label: 'Capablanca: effortless and clear', points: { [CAREER]: 2, [FUND]: 1 } },
      { label: 'Nimzowitsch: strange and deep', points: { [SYSTEM]: 2 } },
      { label: 'Lasker: tough and practical', points: { [MANUAL]: 2 } },
      { label: 'Fischer: sharp and exact', points: { [FISCHER]: 2, [KOTOV]: 1 } },
      { label: 'No favourite', points: {} },
    ],
  },
  {
    id: 'time',
    question: 'How much time do you have for a book?',
    options: [
      { label: 'Ten minutes a day', points: { [FISCHER]: 1, [FUND]: 1, [SILMAN]: 1 } },
      {
        label: 'An evening a week',
        points: { [LOGICAL]: 1, [ATTACK]: 1, [MODERN]: 1, [CAREER]: 1 },
      },
      { label: 'As long as it takes', points: { [SYSTEM]: 1, [MANUAL]: 1, [KOTOV]: 1 } },
    ],
  },
]

/** What sets each book apart, for "also worth a look" on the result page. */
export const QUIZ_ANGLE: Record<string, string> = {
  [FUND]: 'Short and clear, from endings to openings',
  [SYSTEM]: 'Big positional ideas, each with a name',
  [MANUAL]: 'How to think and fight at the board',
  [MODERN]: 'Chess ideas told as history',
  [LOGICAL]: 'Every move of whole games explained',
  [ATTACK]: 'Attacking the king, pattern by pattern',
  [FISCHER]: 'Mating puzzles to solve yourself',
  [SILMAN]: 'Endgames, level by level',
  [KOTOV]: 'How to calculate without getting lost',
  [CAREER]: 'A champion’s own games and story',
}

/** Two books to look at next, for the result page shared without answers. */
export const QUIZ_ALSO: Record<string, [string, string]> = {
  [FUND]: [CAREER, SILMAN],
  [SYSTEM]: [MANUAL, KOTOV],
  [MANUAL]: [SYSTEM, KOTOV],
  [MODERN]: [SYSTEM, ATTACK],
  [LOGICAL]: [FUND, FISCHER],
  [ATTACK]: [FISCHER, MODERN],
  [FISCHER]: [LOGICAL, FUND],
  [SILMAN]: [FUND, KOTOV],
  [KOTOV]: [MANUAL, ATTACK],
  [CAREER]: [FUND, LOGICAL],
}

const ORDER = BOOKS.map((b) => b.slug)

/** Answers as they go in an address: one digit per question, e.g. "120345". */
export const encodeAnswers = (answers: number[]) => answers.join('')

/** The answers in an address, or null when they don't fit the questions. */
export function decodeAnswers(code: string | null): number[] | null {
  if (!code || code.length !== QUIZ.length || !/^\d+$/.test(code)) return null
  const answers = [...code].map(Number)
  return answers.every((a, i) => a < QUIZ[i].options.length) ? answers : null
}

export interface Ranked {
  slug: string
  score: number
}

/** Books the level answer lets through, best first; ties go to the book listed first in BOOKS. */
export function quizRanking(answers: number[], order: string[] = ORDER): Ranked[] {
  const levelQ = QUIZ.findIndex((q) => q.id === 'level')
  const level = QUIZ[levelQ].options[answers[levelQ]]?.level
  const allowed = order.filter(
    (slug) => !level || BOOKS.find((b) => b.slug === slug)?.levels.includes(level),
  )
  const score = new Map(allowed.map((s) => [s, 0]))
  QUIZ.forEach((q, i) => {
    const option = q.options[answers[i]]
    if (!option) return
    for (const [slug, n] of Object.entries(option.points))
      if (score.has(slug)) score.set(slug, score.get(slug)! + n)
  })
  return allowed
    .map((slug, i) => ({ slug, score: score.get(slug)!, i }))
    .sort((a, b) => b.score - a.score || a.i - b.i)
    .map(({ slug, score }) => ({ slug, score }))
}

/** The book with the most points among those the level allows. */
export function quizResult(answers: number[], order: string[] = ORDER): string {
  return quizRanking(answers, order)[0].slug
}

/** The answers that gave a book its points, most points first: at most three, as labels. */
export function quizReasons(answers: number[], slug: string): string[] {
  return QUIZ.map((q, i) => q.options[answers[i]])
    .filter((o): o is QuizOption => !!o && (o.points[slug] ?? 0) > 0)
    .sort((a, b) => b.points[slug] - a.points[slug])
    .slice(0, 3)
    .map((o) => o.label)
}
