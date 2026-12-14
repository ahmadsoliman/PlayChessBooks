// SPDX-License-Identifier: GPL-3.0-or-later
// "Which classic chess book fits your style?": a few quick questions, each answer giving points
// to books (src/content/books.ts). No sign-up; the result has its own page to share.

export interface QuizOption {
  label: string
  /** Points per book slug. */
  points: Record<string, number>
}

export interface QuizQuestion {
  id: string
  question: string
  options: QuizOption[]
}

export const QUIZ: QuizQuestion[] = [
  {
    id: 'level',
    question: 'How would you describe your chess today?',
    options: [
      {
        label: 'I know the rules and some basics',
        points: { 'logical-chess-move-by-move': 3, 'chess-fundamentals': 2 },
      },
      {
        label: 'I play regularly, online or in a club',
        points: {
          'chess-fundamentals': 1,
          'my-system': 2,
          'the-art-of-attack-in-chess': 1,
          'laskers-manual-of-chess': 1,
        },
      },
      {
        label: 'I’m a strong club or tournament player',
        points: {
          'my-system': 2,
          'laskers-manual-of-chess': 2,
          'modern-ideas-in-chess': 1,
          'the-art-of-attack-in-chess': 1,
        },
      },
    ],
  },
  {
    id: 'win',
    question: 'Your favourite way to win a game?',
    options: [
      { label: 'A direct attack on the king', points: { 'the-art-of-attack-in-chess': 3 } },
      { label: 'Slowly squeezing the opponent', points: { 'my-system': 3 } },
      { label: 'Trading down into a won endgame', points: { 'chess-fundamentals': 3 } },
      { label: 'Outlasting them in a messy fight', points: { 'laskers-manual-of-chess': 3 } },
    ],
  },
  {
    id: 'lose',
    question: 'What costs you the most games?',
    options: [
      {
        label: 'I don’t know what to do after the opening',
        points: { 'logical-chess-move-by-move': 2, 'my-system': 1 },
      },
      {
        label: 'I miss my opponent’s threats',
        points: { 'laskers-manual-of-chess': 2, 'logical-chess-move-by-move': 1 },
      },
      { label: 'I mess up won endgames', points: { 'chess-fundamentals': 3 } },
      { label: 'My attacks run out of steam', points: { 'the-art-of-attack-in-chess': 3 } },
    ],
  },
  {
    id: 'read',
    question: 'How do you like to learn?',
    options: [
      { label: 'Whole games, every move explained', points: { 'logical-chess-move-by-move': 3 } },
      {
        label: 'Short rules I can use at the board',
        points: { 'chess-fundamentals': 2, 'laskers-manual-of-chess': 1 },
      },
      { label: 'Big ideas, with names', points: { 'my-system': 3 } },
      { label: 'Stories about the players and their time', points: { 'modern-ideas-in-chess': 3 } },
    ],
  },
  {
    id: 'hero',
    question: 'Pick a player whose games you’d like to play through',
    options: [
      {
        label: 'Morphy or Anderssen: brilliant sacrifices',
        points: { 'modern-ideas-in-chess': 2, 'the-art-of-attack-in-chess': 1 },
      },
      { label: 'Capablanca: effortless and clear', points: { 'chess-fundamentals': 3 } },
      { label: 'Nimzowitsch: strange and deep', points: { 'my-system': 3 } },
      { label: 'Lasker: tough and practical', points: { 'laskers-manual-of-chess': 3 } },
    ],
  },
  {
    id: 'time',
    question: 'How much time do you have for a book?',
    options: [
      {
        label: 'Ten minutes a day',
        points: { 'chess-fundamentals': 2, 'logical-chess-move-by-move': 1 },
      },
      {
        label: 'An evening a week',
        points: {
          'the-art-of-attack-in-chess': 1,
          'modern-ideas-in-chess': 1,
          'logical-chess-move-by-move': 1,
        },
      },
      { label: 'As long as it takes', points: { 'my-system': 2, 'laskers-manual-of-chess': 2 } },
    ],
  },
]

/** The book with the most points; ties go to the book listed first in BOOKS order. */
export function quizResult(answers: number[], order: string[]): string {
  const score = new Map(order.map((s) => [s, 0]))
  QUIZ.forEach((q, i) => {
    const option = q.options[answers[i]]
    if (!option) return
    for (const [slug, n] of Object.entries(option.points))
      score.set(slug, (score.get(slug) ?? 0) + n)
  })
  let best = order[0]
  for (const slug of order) if (score.get(slug)! > score.get(best)!) best = slug
  return best
}
