// SPDX-License-Identifier: GPL-3.0-or-later
// Famous games for the public game pages (/games/<slug>). The moves of a game are facts anyone
// may publish; every word of the notes and stories here is our own. Never copy a book's notes.
// Moves are checked by src/content/content.test.ts.

export interface FamousGame {
  slug: string
  /** "Morphy's Opera Game". */
  name: string
  white: string
  black: string
  /** Short "White vs Black", for titles. */
  vs: string
  event: string
  year: number
  result: '1-0' | '0-1' | '1/2-1/2'
  /** How a game that doesn't end in mate ended; the story says more. Left out: checkmate. */
  endedBy?: 'resignation' | 'time'
  /** The opening page this game belongs to (src/content/openings.ts). */
  opening: string
  /** One sentence for lists and link previews. */
  summary: string
  /** A few short paragraphs, shown on the game's page. */
  story: string[]
  /** Main line in SAN, separated by spaces, no move numbers. */
  moves: string
  /** Our notes after a move, by ply (1 = White's first move). */
  notes: Record<number, string>
  /** The ply whose position the page shows as its picture: the critical moment. */
  keyPly: number
}

export const GAMES: FamousGame[] = [
  {
    slug: 'opera-game',
    name: 'Morphy’s Opera Game',
    white: 'Paul Morphy',
    black: 'Duke Karl of Brunswick and Count Isouard',
    vs: 'Morphy vs the Duke and the Count',
    event: 'Paris Opera, casual game',
    year: 1858,
    result: '1-0',
    opening: 'philidor-defence',
    summary:
      'Morphy plays a two-man team in a box at the opera and shows, in 17 moves, what fast development and open lines are worth.',
    story: [
      'In 1858 the American Paul Morphy was invited to the Paris Opera, and spent the performance playing his hosts, who consulted on every move. The result is the most taught game in chess.',
      'Nothing in it is hard to understand, and that is why it lasts. Black spends early moves on pawn grabs and piece trades; White brings out a new piece almost every move, opens lines towards the black king, and finishes with a queen sacrifice before Black has castled or developed the kingside.',
      'Play it with Guess the move on: at each White move, ask yourself which piece is not working yet.',
    ],
    moves:
      'e4 e5 Nf3 d6 d4 Bg4 dxe5 Bxf3 Qxf3 dxe5 Bc4 Nf6 Qb3 Qe7 Nc3 c6 Bg5 b5 Nxb5 cxb5 Bxb5+ Nbd7 O-O-O Rd8 Rxd7 Rxd7 Rd1 Qe6 Bxd7+ Nxd7 Qb8+ Nxb8 Rd8#',
    notes: {
      6: 'The pin looks active, but Black will soon give up this bishop for the knight to hold on to a pawn.',
      9: 'White recaptures with the queen, which is now developed and eyes b7 and f7 at once.',
      11: 'Another piece joins the game. Count the developed pieces: White has two, Black none.',
      13: 'A double attack on f7 and b7. Black has to block with the queen, which shuts in the f8 bishop.',
      17: 'Every White move so far has developed a piece or created a threat.',
      19: 'A piece for two pawns, to open lines against the king in the centre.',
      23: 'Castling long brings the rook straight to the open d-file. White is now fully developed.',
      25: 'The rook gives itself up to remove the d7 knight, a key defender.',
      27: 'More pressure on the pinned rook on d7. Black has no time to untangle.',
      31: 'The queen sacrifice pulls the last defender, the knight, away from the d-file.',
      33: 'Checkmate: the rook is protected by the bishop, and every black piece is still asleep.',
    },
    keyPly: 30,
  },
  {
    slug: 'immortal-game',
    name: 'The Immortal Game',
    white: 'Adolf Anderssen',
    black: 'Lionel Kieseritzky',
    vs: 'Anderssen vs Kieseritzky',
    event: 'London, casual game',
    year: 1851,
    result: '1-0',
    opening: 'kings-gambit',
    summary:
      'Anderssen gives up a bishop, both rooks and his queen, and mates with three minor pieces.',
    story: [
      'Played in London in 1851, during a break in the first international chess tournament, this casual game became the symbol of the romantic era of chess: attack first, count material later.',
      'White plays the King’s Gambit, lets his king be chased to f1, and keeps bringing pieces towards the black king instead of answering threats. When Black finally grabs both white rooks, the remaining minor pieces are perfectly placed.',
      'Modern engines find improvements for both sides. That doesn’t matter much: the final position, with Black a queen, two rooks and a bishop ahead and mated, is worth seeing once on your own board.',
    ],
    moves:
      'e4 e5 f4 exf4 Bc4 Qh4+ Kf1 b5 Bxb5 Nf6 Nf3 Qh6 d3 Nh5 Nh4 Qg5 Nf5 c6 g4 Nf6 Rg1 cxb5 h4 Qg6 h5 Qg5 Qf3 Ng8 Bxf4 Qf6 Nc3 Bc5 Nd5 Qxb2 Bd6 Bxg1 e5 Qxa1+ Ke2 Na6 Nxg7+ Kd8 Qf6+ Nxf6 Be7#',
    notes: {
      3: 'The King’s Gambit: White offers a pawn to open the f-file and take the centre.',
      6: 'An early queen check. White’s king moves and can no longer castle, but Black’s queen will be chased all game.',
      8: 'A counter-gambit, to pull the bishop away from c4 and f7.',
      21: 'White leaves the bishop on b5 to be taken and brings a rook towards the kingside instead.',
      33: 'The knight lands on d5, the centre of the attack.',
      35: 'White gives up the g1 rook as well. The d6 bishop cuts off the black king’s escape.',
      37: 'Quietly shutting the black queen out of the defence. The a1 rook is offered too.',
      41: 'The attack is now on the king itself.',
      43: 'The queen sacrifice that ends the game.',
      45: 'Checkmate with a bishop and two knights, while Black has almost all of the material.',
    },
    keyPly: 42,
  },
  {
    slug: 'evergreen-game',
    name: 'The Evergreen Game',
    white: 'Adolf Anderssen',
    black: 'Jean Dufresne',
    vs: 'Anderssen vs Dufresne',
    event: 'Berlin, casual game',
    year: 1852,
    result: '1-0',
    opening: 'evans-gambit',
    summary:
      'An Evans Gambit that ends in a combination so fresh that Steinitz called it the evergreen in Anderssen’s laurel wreath.',
    story: [
      'A year after the Immortal Game, Anderssen played this one in Berlin against his friend Jean Dufresne. Wilhelm Steinitz later named it “the evergreen”.',
      'The opening is the Evans Gambit, a pawn given for quick development and open central lines. The middlegame is a race: Black builds threats against the white king on the g-file, while White opens the e-file and the diagonals towards the black king, which never castles.',
      'The finish is a forced sequence of sacrifices starting with a rook on e7. Try to find each White move before it is played.',
    ],
    moves:
      'e4 e5 Nf3 Nc6 Bc4 Bc5 b4 Bxb4 c3 Ba5 d4 exd4 O-O d3 Qb3 Qf6 e5 Qg6 Re1 Nge7 Ba3 b5 Qxb5 Rb8 Qa4 Bb6 Nbd2 Bb7 Ne4 Qf5 Bxd3 Qh5 Nf6+ gxf6 exf6 Rg8 Rad1 Qxf3 Rxe7+ Nxe7 Qxd7+ Kxd7 Bf5+ Ke8 Bd7+ Kf8 Bxe7#',
    notes: {
      7: 'The Evans Gambit: a pawn for time to build the centre with c3 and d4.',
      13: 'White castles and keeps opening lines rather than winning the pawn back.',
      21: 'The bishop on a3 lines up with the knight on e7, close to the black king.',
      33: 'A knight sacrifice that opens the g-file for Black but the e-file for White.',
      38: 'Black takes the f3 knight and threatens mate on g2. White has to be faster.',
      39: 'The combination begins: the rook clears the way on the e-file.',
      41: 'The queen sacrifice drags the king onto the open diagonal.',
      43: 'A double check: the bishop checks and uncovers the rook on d1.',
      47: 'Checkmate. The king is boxed in by its own pieces and the pawn on f6.',
    },
    keyPly: 38,
  },
  {
    slug: 'reti-tartakower-1910',
    name: 'Réti’s queen sacrifice',
    white: 'Richard Réti',
    black: 'Savielly Tartakower',
    vs: 'Réti vs Tartakower',
    event: 'Vienna, casual game',
    year: 1910,
    result: '1-0',
    opening: 'caro-kann',
    summary:
      'Eleven moves, a queen sacrifice and a double check: a short lesson about early queen moves and the uncastled king.',
    story: [
      'Two masters who would both become famous writers about chess, playing a casual game for a small stake in Vienna in 1910. It lasts eleven moves.',
      'Black takes a pawn with the queen while White castles long and lines up a rook on the d-file. When the black king is left in the middle, a queen sacrifice and a double check finish the game at once. In a Vienna newspaper report from April 1910, Black resigned after 10. Bg5+; the mate on move 11 appears in later books.',
      'It is a good first game to play with Guess the move: the winning idea is short, sharp and easy to remember.',
    ],
    moves:
      'e4 c6 d4 d5 Nc3 dxe4 Nxe4 Nf6 Qd3 e5 dxe5 Qa5+ Bd2 Qxe5 O-O-O Nxe4 Qd8+ Kxd8 Bg5+ Kc7 Bd8#',
    notes: {
      2: 'The Caro-Kann: Black prepares ...d5 with the c-pawn, a solid choice.',
      12: 'The queen comes out early to win back the pawn with check.',
      15: 'White castles long. The rook on d1 now stands behind the queen on the d-file, facing the black king.',
      16: 'Black takes the knight. White can’t take back, because the black queen on e5 guards e4. The d-file is the problem.',
      17: 'A queen sacrifice to draw the king onto d8.',
      19: 'A double check from the bishop and the d1 rook: the king must move.',
      21: 'Checkmate with the bishop, guarded by the rook behind it.',
    },
    keyPly: 16,
  },
  {
    slug: 'lasker-thomas-1912',
    name: 'The king hunt to g1',
    white: 'Edward Lasker',
    black: 'George Alan Thomas',
    vs: 'Edward Lasker vs Thomas',
    event: 'London, casual game',
    year: 1912,
    result: '1-0',
    opening: 'dutch-defence',
    summary:
      'A queen sacrifice on h7 drags the black king out of its shelter and all the way to g1, where it is mated.',
    story: [
      'Played in London in 1912 between Edward Lasker (not the world champion Emanuel Lasker) and George Thomas, one of England’s best players of the time.',
      'Black’s kingside is weakened by the early ...f5 of the Dutch Defence. After a queen sacrifice on h7, the black king is driven by checks across the whole board, from h7 to g1, and mated on White’s first rank.',
      'It is the classic example of a king hunt: every check either drives the king forward or takes away its way back.',
    ],
    moves:
      'd4 e6 Nf3 f5 Nc3 Nf6 Bg5 Be7 Bxf6 Bxf6 e4 fxe4 Nxe4 b6 Ne5 O-O Bd3 Bb7 Qh5 Qe7 Qxh7+ Kxh7 Nxf6+ Kh6 Neg4+ Kg5 h4+ Kf4 g3+ Kf3 Be2+ Kg2 Rh2+ Kg1 Kd2#',
    notes: {
      4: 'With ...f5 Black controls e4, but loosens the squares around the future castled king.',
      13: 'The knight takes over the e4 square that ...f5 was meant to control.',
      19: 'The queen joins the attack on h7, supported by the bishop on d3.',
      21: 'The queen sacrifice. Black must take, and the king walks out.',
      23: 'A double check: the knight checks from f6 and uncovers the d3 bishop. The king steps forward, because 12...Kh8 13. Ng6 is mate.',
      27: 'Each check pushes the king one step further up the board.',
      33: 'The king has reached the far side of the board.',
      35: 'The white king steps aside and uncovers the a1 rook along the first rank: checkmate. Castling long would have mated too.',
    },
    keyPly: 21,
  },
  {
    slug: 'rotlewi-rubinstein-1907',
    name: 'Rubinstein’s Immortal Game',
    white: 'Gersz Rotlewi',
    black: 'Akiba Rubinstein',
    vs: 'Rotlewi vs Rubinstein',
    event: 'Łódź',
    year: 1907,
    result: '0-1',
    endedBy: 'resignation',
    opening: 'queens-gambit-declined',
    summary:
      'Rubinstein leaves his queen to be taken, gives up both rooks, and his two bishops finish the job in 25 moves.',
    story: [
      'Played in Łódź on 26 December 1907. Hans Kmoch later called it Rubinstein’s Immortal Game, and Garry Kasparov called it Rubinstein’s most famous creation. White’s first name is spelled Gersz, George or Georg in different sources.',
      'The opening is a quiet Queen’s Gambit with ...c5, the Tarrasch Defence, but White moves the same bishop three times and falls behind. Black’s two bishops end up aimed straight at the white king.',
      'From move 21 every Black move is a threat or a sacrifice: the queen, then a rook, then the other rook. White resigned after Black’s 25th move, with mate on h2 impossible to stop. Try to find each of Black’s last five moves yourself.',
    ],
    moves:
      'd4 d5 Nf3 e6 e3 c5 c4 Nc6 Nc3 Nf6 dxc5 Bxc5 a3 a6 b4 Bd6 Bb2 O-O Qd2 Qe7 Bd3 dxc4 Bxc4 b5 Bd3 Rd8 Qe2 Bb7 O-O Ne5 Nxe5 Bxe5 f4 Bc7 e4 Rac8 e5 Bb6+ Kh1 Ng4 Be4 Qh4 g3 Rxc3 gxh4 Rd2 Qxd2 Bxe4+ Qg2 Rh3',
    notes: {
      6: 'With ...c5 Black hits the centre at once: this is the Tarrasch Defence to the Queen’s Gambit.',
      11: 'White takes on c5, so Black’s bishop gets a free developing move.',
      25: 'This bishop has now moved three times. Black uses the time to bring a rook to the d-file.',
      38: 'With check. This bishop now aims at the white king along the diagonal from b6 to g1.',
      42: 'The queen threatens mate on h2, together with the knight on g4.',
      43: 'White stops the mate and attacks the queen.',
      44: 'Instead of saving the queen, Black takes the knight that guarded e4. The rook on c3 also eyes g3.',
      46: 'The second rook attacks the white queen, the piece that guards e4 along the e-file.',
      48: 'With the queen gone from the e-file, the bishop takes on e4 with check on the long diagonal.',
      49: 'White blocks with the queen, which is now pinned to its own king.',
      50: 'Mate on h2 can only be delayed, by giving up pieces. White resigned.',
    },
    keyPly: 44,
  },
  {
    slug: 'steinitz-von-bardeleben-1895',
    name: 'Steinitz’s brilliancy at Hastings',
    white: 'Wilhelm Steinitz',
    black: 'Curt von Bardeleben',
    vs: 'Steinitz vs von Bardeleben',
    event: 'Hastings tournament, round 10',
    year: 1895,
    result: '1-0',
    endedBy: 'time',
    opening: 'italian-game',
    summary:
      'A Giuoco Piano that ends with a white rook checking the black king again and again, because the moment it stops, White is mated.',
    story: [
      'Played on 17 August 1895 in round 10 of the great Hastings tournament, which the young American Harry Nelson Pillsbury won, this game was given the tournament’s first brilliancy prize.',
      'The opening is the Italian Game with c3 and d4. White gives up a pawn to open the centre, keeps the black king from castling, and lands a knight on e6. The famous moment is 22. Rxe7+, a rook that can’t be taken, followed by a string of rook checks.',
      'Von Bardeleben never resigned: he left the hall and lost on time. Why he left, and what Steinitz showed the spectators afterwards, is told in different ways, and the dramatic versions in some books aren’t backed by reports from the time. Edward Winter’s article on the game sets out what is known.',
    ],
    moves:
      'e4 e5 Nf3 Nc6 Bc4 Bc5 c3 Nf6 d4 exd4 cxd4 Bb4+ Nc3 d5 exd5 Nxd5 O-O Be6 Bg5 Be7 Bxd5 Bxd5 Nxd5 Qxd5 Bxe7 Nxe7 Re1 f6 Qe2 Qd7 Rac1 c6 d5 cxd5 Nd4 Kf7 Ne6 Rhc8 Qg4 g6 Ng5+ Ke8 Rxe7+ Kf8 Rf7+ Kg8 Rg7+ Kh8 Rxh7+',
    notes: {
      5: 'The Italian Game: the bishop aims at f7, which only the black king defends.',
      7: 'The Giuoco Piano with c3: White prepares d4 and a big pawn centre.',
      17: 'White castles and lets the d-pawn stay isolated, trusting quick development.',
      27: 'The rook pins the knight on e7 to the black king.',
      36: 'Black unpins the knight by walking the king to f7, but it will not be safe there either.',
      33: 'A pawn given up to free the d4 square for the knight.',
      37: 'The knight lands on e6, in the middle of Black’s position.',
      43: 'The rook can’t be taken: 22...Qxe7 23. Rxc8+ Rxc8 24. Qxc8+ wins a whole rook, and 22...Kxe7 lets the queen and rook hunt the king.',
      44: 'Black’s queen on d7 is hanging, but 23. Qxd7 loses to 23...Rxc1+ 24. Re1 Rxe1 mate. White has to keep checking.',
      45: 'Check again. The rook is guarded by the knight on g5.',
      49: 'Taking the h-pawn opens the h-file for White’s queen. Black left the hall here and lost on time.',
    },
    keyPly: 43,
  },
  {
    slug: 'levitsky-marshall-1912',
    name: 'The Gold Coins Game',
    white: 'Stepan Levitsky',
    black: 'Frank Marshall',
    vs: 'Levitsky vs Marshall',
    event: 'Breslau, German Chess Federation congress',
    year: 1912,
    result: '0-1',
    endedBy: 'resignation',
    opening: 'french-defence',
    summary:
      'Marshall ends the game by putting his queen where three white pieces can take it, and every capture loses.',
    story: [
      'Played at Breslau (today Wrocław) on 20 July 1912, in the masters’ tournament of the German Chess Federation’s congress.',
      'The game is famous for its last move, 23...Qg3. Marshall said that spectators showered the board with gold coins. Others doubted it: his wife Caroline is reported to have denied even a shower of pennies, and Eric Schiller wrote that people may simply have been paying off their bets.',
      'Not everyone admires the move itself. Christian Hesse called it the most overrated move in chess history, because 23...Qb4 also wins easily. It is still one of the prettiest finishes to find yourself: stop at move 23 and look for it.',
    ],
    moves:
      'd4 e6 e4 d5 Nc3 c5 Nf3 Nc6 exd5 exd5 Be2 Nf6 O-O Be7 Bg5 O-O dxc5 Be6 Nd4 Bxc5 Nxe6 fxe6 Bg4 Qd6 Bh3 Rae8 Qd2 Bb4 Bxf6 Rxf6 Rad1 Qc5 Qe2 Bxc3 bxc3 Qxc3 Rxd5 Nd4 Qh5 Ref8 Re5 Rh6 Qg5 Rxh3 Rc5 Qg3',
    notes: {
      3: 'After 1. d4 e6 2. e4 the game has become a French Defence.',
      6: 'Marshall’s own line, striking at the centre at once. It is thought dubious today.',
      22: 'Black takes back towards the centre, and the f-file opens for the black rooks.',
      38: 'The knight jumps to d4, attacking the queen on e2 and eyeing f3, close to the white king.',
      44: 'Black takes the bishop. 23. gxh3 would allow 23...Nf3+, hitting the king, queen and rook at once.',
      45: 'The rook attacks the black queen.',
      46: 'Three captures, three losses: 24. hxg3 Ne2 mate; 24. fxg3 Ne2+ 25. Kh1 Rxf1 mate; 24. Qxg3 Ne2+ 25. Kh1 Nxg3+ and Black stays a piece up. White resigned.',
    },
    keyPly: 45,
  },
]

export const gameBySlug = (slug: string) => GAMES.find((g) => g.slug === slug) ?? null

/** "1. e4 e5 2. Nf3 d6" */
export function numbered(moves: string): string {
  return moves
    .split(' ')
    .map((san, i) => (i % 2 === 0 ? `${i / 2 + 1}. ${san}` : san))
    .join(' ')
}
