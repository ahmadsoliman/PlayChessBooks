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
  /** Books on the site that use the opening, with one sentence each (src/content/books.ts). */
  books?: { slug: string; note: string }[]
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
  {
    slug: 'italian-game',
    name: 'Italian Game',
    moves: 'e4 e5 Nf3 Nc6 Bc4',
    summary:
      'White’s bishop goes to c4 to aim at f7, the square only Black’s king defends, and White prepares to take the centre with c3 and d4.',
    ideas: [
      'The Italian Game is one of the oldest openings in chess: games by Gioachino Greco from around 1620 already show its main idea, 4. c3. After 3...Bc5 it is called the Giuoco Piano, usually translated as “the quiet game”, although it is often anything but quiet.',
      'White’s classic plan is c3 and d4, building a big pawn centre and gaining time against the bishop on c5. The slower modern way is d3, the Giuoco Pianissimo, which keeps the centre closed. Black can also answer 3. Bc4 with 3...Nf6, the sharper Two Knights Defence, and the Evans Gambit, 4. b4, is another branch of the same opening.',
    ],
    tips: [
      'As Black, after 3...Nf6 4. Ng5 the f7 square is under fire. Lines where Black takes back on d5 with the knight, such as the Fried Liver, are hard to defend at the board.',
      'As White, don’t grab the e5 pawn after 3...Nd4: 4. Nxe5? Qg5 5. Nxf7? Qxg2 6. Rf1 Qxe4+ 7. Be2 Nf3 is mate. The calm 4. Nxd4 is better.',
      'Count developed pieces, not pawns. In the Italian the side that castles first and gets the rooks to the centre usually gets the attack.',
    ],
    game: 'steinitz-von-bardeleben-1895',
  },
  {
    slug: 'french-defence',
    name: 'French Defence',
    moves: 'e4 e6',
    summary:
      'Black answers 1.e4 with ...e6 and ...d5: a solid wall of pawns, a little less space, and counterplay against White’s centre.',
    ideas: [
      'The name comes from a correspondence match between London and Paris in 1834, in which the Paris team played it. After 2. d4 d5 the e4 pawn is challenged at once, and White has to choose: defend it with 3. Nc3 or 3. Nd2, push past with 3. e5, or exchange with 3. exd5.',
      'The e6 pawn makes Black solid but shuts in the light-squared bishop, so often that players call it the French bishop. Black’s counterplay comes from striking at White’s pawn chain, usually with ...c5 and sometimes later with ...f6. Aron Nimzowitsch, the author of My System, thought the Advance Variation with 3. e5 was White’s best and added many ideas to it.',
      'Not everyone liked it: Wilhelm Steinitz called the French the dullest of all openings.',
    ],
    tips: [
      'As Black, plan where the c8 bishop will go before it becomes your worst piece.',
      'As Black, the ...c5 break is your main counterplay: don’t wait too long for it.',
      'As White in the Advance Variation, keep the d4 pawn, the base of your chain, well protected.',
    ],
    game: 'levitsky-marshall-1912',
    books: [
      {
        slug: 'chess-fundamentals',
        note: 'Three of Capablanca’s own games in the book (Games 4, 6 and 12) are French Defences, explained in his words.',
      },
      {
        slug: 'my-system',
        note: 'Nimzowitsch’s ideas about pawn chains grew out of positions like the French Advance.',
      },
    ],
  },
  {
    slug: 'queens-gambit-declined',
    name: 'Queen’s Gambit Declined',
    moves: 'd4 d5 c4 e6',
    summary:
      'Black doesn’t take the pawn on c4 and holds the centre with ...e6: the classical answer to the Queen’s Gambit.',
    ideas: [
      'After 1. d4 d5 2. c4 White offers the c-pawn to pull Black’s d-pawn away from the centre. With 2...e6 Black declines and keeps a pawn on d5. It was the main opening of the classical era: all but two of the 34 games of the 1927 world championship match between Alekhine and Capablanca began with it.',
      'The move ...e6 frees Black’s dark-squared bishop but shuts in the light-squared one, and much of Black’s play is about freeing that bishop and the position with ...c5 or ...e5. Capablanca made ...Nd5, to trade pieces, a well-known freeing idea. When Black plays an early ...c5, as Rubinstein did in his famous game, it is the Tarrasch Defence, where Black often accepts an isolated d-pawn for active pieces.',
    ],
    tips: [
      'As White in the Exchange Variation (cxd5 exd5), the classic plan is a minority attack: b4 and b5 against Black’s queenside pawns.',
      'As Black, don’t rush to free the c8 bishop with a pawn move that leaves d5 weak. Trading a pair of pieces first often gives it room.',
      'In the Tarrasch Defence, the isolated d-pawn gives Black space and open lines in the middlegame, but it can become a target in the endgame.',
    ],
    game: 'rotlewi-rubinstein-1907',
    books: [
      {
        slug: 'chess-fundamentals',
        note: 'Four of the book’s illustrative games (Games 1, 2, 9 and 14) are Queen’s Gambits Declined, with Capablanca’s notes.',
      },
    ],
  },
]

export const openingBySlug = (slug: string) => OPENINGS.find((o) => o.slug === slug) ?? null
