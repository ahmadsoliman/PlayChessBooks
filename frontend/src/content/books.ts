// SPDX-License-Identifier: GPL-3.0-or-later
// Book pages (/chess-books/<slug>): classic chess books described in our own words. No text,
// diagrams, covers or games copied from the books: the point is "bring your own copy".

export type Level = 'beginner' | 'club' | 'advanced'

export interface Book {
  slug: string
  title: string
  author: string
  /** First published (the original language when it was not English), as shown after "first published". */
  year: string
  /** Said before the year when the first edition is not the one meant, e.g. "in English". */
  yearNote?: string
  levels: Level[]
  /** One sentence for lists and link previews. */
  summary: string
  about: string[]
  /** What you learn, as short points. */
  teaches: string[]
  /** Who it suits, one sentence. */
  forWho: string
  /** What it won't do for you, said plainly: shown on its page and as a quiz result. */
  notFor: string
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
    notFor:
      'It won’t give you an opening repertoire: the openings get a few pages of principles. It is also old and short, so its notes leave a lot for you to work out.',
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
    notFor:
      'It is not a first book. It assumes you already play whole games with some confidence, and its opinionated style doesn’t suit everyone.',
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
    notFor:
      'It won’t give you puzzles to solve or a quick list of rules, and some of it is more philosophy than chess.',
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
    notFor:
      'It is a history of ideas, not a course: no exercises, and no quick fix for a particular weakness.',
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
    notFor:
      'Engines have found mistakes in some of its old analysis, so take its verdicts on single moves with care. It explains games; it doesn’t give you positions to solve.',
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
    notFor:
      'It is hard going for beginners, and it is about attacking only: not defending, not endgames.',
    game: 'lasker-thomas-1912',
  },
  {
    slug: 'bobby-fischer-teaches-chess',
    title: 'Bobby Fischer Teaches Chess',
    author: 'Bobby Fischer, Stuart Margulies and Donn Mosenfelder',
    year: '1966',
    levels: ['beginner'],
    summary:
      'A self-teaching course of mating puzzles: answer the question, turn the page, and see at once whether you were right.',
    about: [
      'Written by Bobby Fischer with Stuart Margulies and Donn Mosenfelder, it first appeared in 1966 as a programmed-learning course: every page asks a question and the next one gives the answer, so when you are wrong you go back and try again.',
      'It needs no chess notation; moves are shown with arrows and plain words. Almost all of it is about finding checkmate, with special attention to mates on the back rank, and some positions come from Fischer’s own games. It is often called one of the best-selling chess books ever, though the usual figure, about a million copies, is an estimate.',
    ],
    teaches: [
      'Back-rank mates, and how to spot them',
      'Removing a defender before the mate',
      'Seeing short mating sequences from the whole board',
      'Learning from a wrong answer straight away',
    ],
    forWho: 'Beginners, younger players included, who miss mates for themselves or walk into them.',
    notFor:
      'It is about mating patterns and little else: no openings, no endgames, no plans. Players past the beginner stage will find it easy.',
    game: 'levitsky-marshall-1912',
  },
  {
    slug: 'silmans-complete-endgame-course',
    title: 'Silman’s Complete Endgame Course',
    author: 'Jeremy Silman',
    year: '2007',
    levels: ['beginner', 'club', 'advanced'],
    summary:
      'Endgames sorted by playing strength: learn the endings you need now, and come back for the next section as you improve.',
    about: [
      'Most endgame books are ordered by material: pawn endings, then rook endings, and so on. Jeremy Silman orders his by rating instead. Each section holds what a player of that level needs, from the basic mates, through the opposition and the classic rook endings known as the Lucena and Philidor positions, to more advanced ideas such as triangulation.',
      'It is a modern book, first published in 2007, rather than an old classic. It is here because it is the endgame book improving players are told to read most often, and because its order makes it easy to stop at your own level.',
    ],
    teaches: [
      'The basic mates and simple pawn endings',
      'The opposition and triangulation',
      'The Lucena and Philidor rook endings',
      'Which endings to learn first at your level',
    ],
    forWho:
      'Players of any level below master whose won endgames keep turning into draws or losses.',
    notFor:
      'It is a modern book, not an old classic, and it covers endgames only: nothing on openings or middlegame plans.',
    game: 'opera-game',
  },
  {
    slug: 'think-like-a-grandmaster',
    title: 'Think Like a Grandmaster',
    author: 'Alexander Kotov',
    year: '1971',
    yearNote: 'in English',
    levels: ['club', 'advanced'],
    summary:
      'How to calculate at the board: pick your candidate moves, look at each one once, and stop thinking in circles.',
    about: [
      'The Soviet grandmaster Alexander Kotov wrote this book about how to think during a game, not about where the pieces belong. Translated from Russian by Bernard Cafferty, it came out in English in 1971.',
      'Its best-known advice is to list the candidate moves first and then examine each one in turn, building what Kotov called a tree of analysis. It also describes a trap every tournament player knows: thinking for a long time without reaching a decision, running short of time, and then playing a quick, bad move.',
    ],
    teaches: [
      'Finding the candidate moves before you calculate',
      'Building a tree of analysis, one line at a time',
      'Avoiding the long think that ends in a blunder',
    ],
    forWho:
      'Club players who calculate a lot and still blunder, or who often end up short of time.',
    notFor:
      'It is hard going below club level, and it teaches how to think rather than what to play: little on openings or endgame technique.',
    game: 'rotlewi-rubinstein-1907',
  },
  {
    slug: 'my-chess-career',
    title: 'My Chess Career',
    author: 'José Raúl Capablanca',
    year: '1920',
    levels: ['beginner', 'club'],
    summary:
      'Capablanca’s own story of his chess life, told through his games, with short and clear notes.',
    about: [
      'Capablanca published My Chess Career in 1920, a year before he became world champion. It is part autobiography and part collection of his games, and it includes games he lost, with what he learned from them.',
      'The notes are short, with few long variations, and the prose is easy, so you can follow a whole game without getting lost. It goes well with Chess Fundamentals, his other classic, which you can read here free.',
    ],
    teaches: [
      'How a world champion explains his own games',
      'Clear, simple plans in the middlegame',
      'Learning from the games you lose',
    ],
    forWho:
      'Players who enjoy whole games and the stories behind them, and anyone who liked Chess Fundamentals.',
    notFor:
      'Its notes are short and its variations few: it shows how Capablanca thought, not drills to practise. Part of it is a life story rather than a lesson.',
    game: 'steinitz-von-bardeleben-1895',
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
    books: [
      'logical-chess-move-by-move',
      'chess-fundamentals',
      'bobby-fischer-teaches-chess',
      'silmans-complete-endgame-course',
      'my-chess-career',
    ],
  },
  {
    slug: 'club-players',
    title: 'The best classic chess books for club players',
    intro:
      'You play in a club or online and want to understand plans, not only tactics. These are the classics that strong players keep recommending.',
    books: [
      'my-system',
      'laskers-manual-of-chess',
      'chess-fundamentals',
      'think-like-a-grandmaster',
      'silmans-complete-endgame-course',
      'modern-ideas-in-chess',
    ],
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
