// SPDX-License-Identifier: GPL-3.0-or-later
// Opening pages (/openings/<slug>): the opening's idea in our own words, and a famous game that
// shows it (src/content/games.ts).

export interface Opening {
  slug: string
  name: string
  /** The opening's first moves in SAN, separated by spaces, no move numbers. */
  moves: string
  summary: string
  ideas: string[]
  /** What to watch out for, as short tips. */
  tips: string[]
  game: string
}

export const OPENINGS: Opening[] = [
  {
    slug: 'philidor-defence',
    name: 'Philidor Defence',
    moves: 'e4 e5 Nf3 d6',
    summary:
      'A solid answer to 1.e4 e5 2.Nf3: Black defends the e5 pawn with a pawn instead of a piece.',
    ideas: [
      'Named after François-André Danican Philidor, the great 18th-century player and composer, the opening keeps the e5 pawn firmly protected and avoids early tactics.',
      'The price is space and time. The move ...d6 blocks the f8 bishop, so Black develops more slowly than in the open games after 2...Nc6, and White can open the centre with d4 while Black is still getting organised.',
    ],
    tips: [
      'As Black, develop the kingside before going for pawns: the Opera Game shows what happens otherwise.',
      'As White, d4 and quick piece play are the usual way to make the slower development count.',
    ],
    game: 'opera-game',
  },
  {
    slug: 'kings-gambit',
    name: 'King’s Gambit',
    moves: 'e4 e5 f4',
    summary:
      'White offers the f-pawn on move two to deflect Black’s e-pawn, take the centre and open the f-file.',
    ideas: [
      'The King’s Gambit was the main weapon of the romantic era in the 19th century, when attack was valued above everything. White hopes to follow up with d4 and Nf3, and to use the open f-file against f7.',
      'Accepting with 2...exf4 is the principled reply. Black can keep the pawn with ...g5, give it back for development, or hit back in the centre with ...d5.',
    ],
    tips: [
      'White’s own king is weakened by f4: early queen checks on h4 are a real resource for Black.',
      'Both sides should count tempi, not pawns: the side that develops faster usually wins the attack.',
    ],
    game: 'immortal-game',
  },
  {
    slug: 'evans-gambit',
    name: 'Evans Gambit',
    moves: 'e4 e5 Nf3 Nc6 Bc4 Bc5 b4',
    summary:
      'In the Italian Game White gives the b-pawn to gain time for c3 and d4 and a quick attack.',
    ideas: [
      'Invented by the Welsh sea captain William Evans in the 1820s, the gambit hits the c5 bishop with a pawn. After ...Bxb4 and c3, the bishop has to move again while White builds a big centre with d4.',
      'The resulting positions are open, with lines towards f7 and the black king. Black can return the pawn at the right moment to catch up in development.',
    ],
    tips: [
      'As Black, castling quickly matters more than holding on to the extra pawn.',
      'As White, the bishop on a3 often stops Black from castling short.',
    ],
    game: 'evergreen-game',
  },
  {
    slug: 'caro-kann',
    name: 'Caro-Kann Defence',
    moves: 'e4 c6',
    summary:
      'A solid defence to 1.e4: Black prepares ...d5 with the c-pawn and keeps a sound pawn structure.',
    ideas: [
      'Named after Horatio Caro and Marcus Kann, who analysed it in the 1880s, the Caro-Kann challenges the centre with ...d5 while keeping the light-squared bishop free to come out.',
      'It has a reputation for solidity, and has been played by world champions from Capablanca to Karpov. Its main danger is falling behind in development in the lines where Black takes on e4.',
    ],
    tips: [
      'After ...dxe4 and Nxe4, develop the knights and bishops before going after pawns with the queen.',
      'Watch the d-file: if White castles long, a king left on e8 can be in danger.',
    ],
    game: 'reti-tartakower-1910',
  },
  {
    slug: 'dutch-defence',
    name: 'Dutch Defence',
    moves: 'd4 f5',
    summary:
      'An ambitious answer to 1.d4: Black grabs the e4 square with the f-pawn and plays for the kingside.',
    ideas: [
      'With ...f5 Black fights for e4 straight away and often builds a kingside attack. The pawn move also loosens the black king’s shelter, especially the e8–h5 diagonal and the h7 square.',
      'White’s classic plans are to fight for e4 with Nc3 and e4, or to exploit the loosened kingside with pieces aimed at h7.',
    ],
    tips: [
      'As Black, keep an eye on the h5–e8 diagonal and on h7 once you have castled.',
      'As White, trading Black’s defending knight on f6 often prepares an attack on h7.',
    ],
    game: 'lasker-thomas-1912',
  },
]

export const openingBySlug = (slug: string) => OPENINGS.find((o) => o.slug === slug) ?? null
