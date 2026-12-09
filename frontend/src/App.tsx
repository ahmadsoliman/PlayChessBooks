// SPDX-License-Identifier: GPL-3.0-or-later
import fixture from './fixtures/bishop-vs-pawns.lesson.json'
import type { Lesson, MoveNode } from './types/lesson'

const lesson = fixture as Lesson

function Tree({ node, depth }: { node: MoveNode; depth: number }) {
  return (
    <>
      {node.children.map((c) => (
        <div key={c.id} style={{ paddingLeft: depth * 16 }}>
          <span className={c.isMainLine ? 'font-bold' : ''}>{c.san}</span>
          <Tree node={c} depth={c === node.children[0] ? depth : depth + 1} />
        </div>
      ))}
    </>
  )
}

export default function App() {
  return (
    <main className="p-4 font-mono text-sm">
      <h1 className="mb-2 text-lg font-bold">{lesson.title}</h1>
      <p className="mb-4">{lesson.startFen}</p>
      <Tree node={lesson.root} depth={0} />
    </main>
  )
}
