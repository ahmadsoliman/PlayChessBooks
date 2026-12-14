// SPDX-License-Identifier: GPL-3.0-or-later
// Book pages (/chess-books/<slug>): classic chess books described in our own words. No text,
// diagrams, covers or games copied from the books: the point is "bring your own copy".

export type Level = 'beginner' | 'club' | 'advanced'

export interface Book {
  slug: string
  title: string
  author: string
  /** First published (the original language when it was not English). */
  year: string
  levels: Level[]
  /** One sentence for lists and link previews. */
  summary: string
  about: string[]
  /** What you learn, as short points. */
  teaches: string[]
  /** Who it suits, one sentence. */
  forWho: string
  /** A famous game to warm up with, in the spirit of the book (src/content/games.ts). */
  game: string
}

export const BOOKS: Book[] = [
  {
    slug: 'chess-fundamentals',
    title: 'Chess Fundamentals',
    author: 'José Raúl Capablanca',
    year: '1921',
    levels: ['beginner', 'club'],
    summary:
      'The world champion’s short course in clear chess, starting from simple endings and working back to the opening.',
    about: [
      'Capablanca wrote Chess Fundamentals the year he became world champion. It is famous for its order: it starts with simple endings, because that is where the value of each piece is easiest to see, then moves on to middlegame plans and only briefly to the opening.',
      'The explanations are short and practical, in the style of Capablanca’s own play: simple moves, clear plans, no unnecessary complications.',
    ],
    teaches: [
      'Basic mates and king-and-pawn endings',
      'How to use the king in the endgame',
      'Simple middlegame plans and when to trade',
      'Opening principles rather than long lines',
    ],
    forWho:
      'Beginners and club players who want a strong base, and anyone whose endgames feel shaky.',
    game: 'opera-game',
  },
  {
    slug: 'my-system',
    title: 'My System',
    author: 'Aron Nimzowitsch',
    year: '1925',
    levels: ['club', 'advanced'],
    summary:
      'The book that gave positional chess its vocabulary: blockade, overprotection, prophylaxis, open files and outposts.',
    about: [
      'Nimzowitsch was one of the founders of the hypermodern school, and My System is his attempt to turn positional chess into a set of named ideas you can learn one by one.',
      'The first part explains the elements (open files, the seventh rank, passed pawns, pins, exchanges); the second shows how they combine in real positions. The tone is personal and opinionated, which is part of its charm.',
    ],
    teaches: [
      'Open files and the seventh rank',
      'Blockading passed pawns',
      'Prophylaxis and overprotection',
      'Pawn chains and where to attack them',
    ],
    forWho:
      'Club players from around 1400 who want to understand why strong players choose quiet moves.',
    game: 'reti-tartakower-1910',
  },
  {
    slug: 'laskers-manual-of-chess',
    title: 'Lasker’s Manual of Chess',
    author: 'Emanuel Lasker',
    year: '1925',
    levels: ['club', 'advanced'],
    summary:
      'The longest-reigning world champion explains chess as a fight: principles, plans and practical decisions.',
    about: [
      'Emanuel Lasker was world champion for 27 years. His manual covers the whole game, from openings and combinations to positional play and the endgame, but its real subject is how to think during a game.',
      'Lasker cared about principles you can apply at the board rather than variations to memorise. Parts of the book are philosophical; most of it is practical.',
    ],
    teaches: [
      'Opening principles, explained instead of memorised',
      'Combinations and how to look for them',
      'Evaluating positions and making plans',
      'Practical decision-making in a fight',
    ],
    forWho: 'Club players who like to understand the reasons behind moves.',
    game: 'evergreen-game',
  },
  {
    slug: 'modern-ideas-in-chess',
    title: 'Modern Ideas in Chess',
    author: 'Richard Réti',
    year: '1922',
    levels: ['club', 'advanced'],
    summary:
      'A history of chess ideas, from the romantic attackers to the hypermoderns, told through the masters who had them.',
    about: [
      'Réti, one of the leading hypermodern players, traces how chess thinking developed: the romantic sacrifices of Anderssen and Morphy, Steinitz’s positional theory, and the new ideas of his own generation.',
      'Each chapter shows a style of play through the player who represented it, which makes it a good way to learn why certain moves were once fashionable and later abandoned.',
    ],
    teaches: [
      'Why open games and gambits dominated the 19th century',
      'Steinitz’s ideas about positional advantage',
      'Hypermodern control of the centre from a distance',
      'How to learn from the history of master games',
    ],
    forWho:
      'Players who enjoy chess history and want to see how ideas grew from one generation to the next.',
    game: 'immortal-game',
  },
  {
    slug: 'logical-chess-move-by-move',
    title: 'Logical Chess: Move by Move',
    author: 'Irving Chernev',
    year: '1957',
    levels: ['beginner', 'club'],
    summary:
      'Complete master games with every single move explained, in plain words for improving players.',
    about: [
      'Chernev’s idea was simple: take complete master games and explain every move, not only the critical ones. The result reads like a patient teacher sitting next to you at the board.',
      'The explanations keep coming back to the same handful of principles, which is how they stick.',
    ],
    teaches: [
      'Why each move is played, not only the key ones',
      'Development, centre control and king safety in practice',
      'Classic kingside attacks',
      'Simple positional plans in queen’s pawn openings',
    ],
    forWho: 'Beginners and early club players who want to understand whole games.',
    game: 'opera-game',
  },
  {
    slug: 'the-art-of-attack-in-chess',
    title: 'The Art of Attack in Chess',
    author: 'Vladimir Vuković',
    year: 'the 1960s',
    levels: ['club', 'advanced'],
    summary:
      'A systematic study of attacking the king: the classic sacrifices, the attacking patterns and when they work.',
    about: [
      'Vuković organises attacking chess by patterns: attacks on the castled king, the classic bishop sacrifice on h7, attacks along files and diagonals, and the king hunt.',
      'For each pattern he explains the conditions that make it work, so that you learn when to sacrifice and when not to.',
    ],
    teaches: [
      'The classic bishop sacrifice on h7',
      'Attacks on the castled king with pieces and pawns',
      'Mating patterns and how to set them up',
      'When an attack is justified',
    ],
    forWho: 'Club players who want to attack with a plan instead of hoping.',
    game: 'lasker-thomas-1912',
  },
]

export const bookBySlug = (slug: string) => BOOKS.find((b) => b.slug === slug) ?? null

export interface BookList {
  slug: string
  title: string
  intro: string
  books: string[]
}

export const BOOK_LISTS: BookList[] = [
  {
    slug: 'beginners',
    title: 'The best classic chess books for beginners',
    intro:
      'You know how the pieces move and want to stop losing to simple tricks. These books explain the basics in plain words, and each one is easier to follow when you play the moves on a board.',
    books: ['logical-chess-move-by-move', 'chess-fundamentals'],
  },
  {
    slug: 'club-players',
    title: 'The best classic chess books for club players',
    intro:
      'You play in a club or online and want to understand plans, not only tactics. These are the classics that strong players keep recommending.',
    books: ['my-system', 'laskers-manual-of-chess', 'chess-fundamentals', 'modern-ideas-in-chess'],
  },
  {
    slug: 'attacking-chess',
    title: 'The best classic books on attacking chess',
    intro:
      'You want to checkmate more often. Start with the patterns, then see how the old masters set them up.',
    books: ['the-art-of-attack-in-chess', 'logical-chess-move-by-move', 'modern-ideas-in-chess'],
  },
]

export const listBySlug = (slug: string) => BOOK_LISTS.find((l) => l.slug === slug) ?? null
