// SPDX-License-Identifier: GPL-3.0-or-later
// Measure how well each Play vs computer level plays (PRD §25.4). Runs Stockfish (the same
// WASM build as the app) in Node: makes test positions by engine self-play, lets every level
// pick a move, and scores each move with a depth-12 search. Prints the average loss per move
// in centipawns and how many moves lose more than two pawns.
//   node scripts/engine-strength.mjs [games=10]
// Keep LEVELS in step with src/lib/engine/uci.ts.
import { spawn } from 'node:child_process'
import { createRequire } from 'node:module'
import { Chess } from 'chess.js'

const require = createRequire(import.meta.url)
const SF = require.resolve('stockfish/bin/stockfish-19-lite-single.js')
const skill = (n) => ({ UCI_LimitStrength: false, 'Skill Level': n })
const LEVELS = [
  ['Beginner', skill(0), 'depth 1'],
  ['Casual', skill(3), 'depth 3'],
  ['Club', skill(6), 'depth 5'],
  ['Strong club', skill(10), 'depth 8'],
  ['Expert', skill(14), 'depth 10'],
  ['Master', skill(18), 'depth 14 movetime 900'],
  ['Full strength', skill(20), 'movetime 1500'],
]
const GAMES = Number(process.argv[2] ?? 10)

const proc = spawn('node', [SF])
let buf = ''
let onLine = () => {}
proc.stdout.on('data', (d) => {
  buf += d
  for (let i; (i = buf.indexOf('\n')) >= 0;) {
    const line = buf.slice(0, i).trim()
    buf = buf.slice(i + 1)
    onLine(line)
  }
})
const send = (c) => proc.stdin.write(c + '\n')
const until = (prefix, cmd) =>
  new Promise((resolve) => {
    const lines = []
    onLine = (l) => {
      lines.push(l)
      if (l.startsWith(prefix)) resolve(lines)
    }
    if (cmd) send(cmd)
  })
const options = async (o) => {
  for (const [k, v] of Object.entries(o)) send(`setoption name ${k} value ${v}`)
  await until('readyok', 'isready')
}
const bestMove = async (fen, go) => {
  send(`position fen ${fen}`)
  return (await until('bestmove', `go ${go}`)).at(-1).split(' ')[1]
}
const score = async (fen) => {
  send(`position fen ${fen}`)
  const info = (await until('bestmove', 'go depth 12')).filter((l) => l.includes(' score ')).at(-1)
  const t = info.split(' ')
  const [kind, value] = [t[t.indexOf('score') + 1], Number(t[t.indexOf('score') + 2])]
  return kind === 'mate' ? Math.sign(value) * 3000 : value
}

await until('uciok', 'uci')
await options(skill(20))

// Positions: self-play after four random moves, a position every six moves.
let seed = 11
const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647
const fens = []
for (let g = 0; g < GAMES; g++) {
  const chess = new Chess()
  for (let i = 0; i < 4; i++) {
    const moves = chess.moves()
    chess.move(moves[Math.floor(random() * moves.length)])
  }
  for (let i = 0; i < 40 && !chess.isGameOver(); i++) {
    chess.move(await bestMove(chess.fen(), 'depth 8'))
    if (i % 6 === 3) fens.push(chess.fen())
  }
}

const picks = {}
for (const [name, opts, go] of LEVELS) {
  send('ucinewgame')
  await options(opts)
  picks[name] = []
  for (const fen of fens) picks[name].push(await bestMove(fen, go))
}

await options(skill(20))
console.log(`${fens.length} positions`)
for (const [name] of LEVELS) {
  let loss = 0
  let blunders = 0
  for (let i = 0; i < fens.length; i++) {
    const best = await score(fens[i])
    const chess = new Chess(fens[i])
    const uci = picks[name][i]
    chess.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] })
    const lost = Math.max(0, Math.min(1000, best + (await score(chess.fen()))))
    loss += lost
    if (lost > 200) blunders++
  }
  console.log(
    `${name.padEnd(14)} average loss ${String(Math.round(loss / fens.length)).padStart(4)} cp,` +
      ` moves losing > 2 pawns: ${blunders}/${fens.length}`,
  )
}
proc.kill()
