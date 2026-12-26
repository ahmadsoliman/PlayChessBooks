/* SPDX-License-Identifier: GPL-3.0-or-later */
/* Generated from docs/lesson.schema.json by json-schema-to-typescript. Do not edit; run npm run gen:types. */

/**
 * Wrapper so one JSON Schema file holds every type the frontend needs.
 */
export interface PlayChessBooks {
  lesson: Lesson
  group: Group
}
export interface Lesson {
  schemaVersion: 1
  id: string
  groupId: string | null
  title: string
  createdAt: string
  source: LessonSource
  headers: {
    [k: string]: string
  }
  startFen: string
  intro: TextBlock[]
  root: MoveNode
  /**
   * What could not be read on the page; empty when all was read
   */
  readingNotes: ReadingNote[]
  /**
   * The page text as read; absent in lessons saved before it
   */
  reading?: PageReading | null
  /**
   * The move played just before the start position, when the text names it
   */
  lastMove?: BookMove | null
}
export interface LessonSource {
  diagramLabel: string | null
  bookStyle: 'figurine-wb'
  book: BookRef | null
}
/**
 * Where in a PDF book the lesson came from (PRD §24.6). The book itself stays in the
 * browser; this only lets the lesson link back to its page.
 */
export interface BookRef {
  bookId: string
  title: string
  page: number
  regionId: string
}
/**
 * One paragraph of the author's text.
 */
export interface TextBlock {
  segments: (TextSegment | MoveRefSegment | SquareRefSegment)[]
}
export interface TextSegment {
  kind: 'text'
  text: string
}
/**
 * A move mentioned inside a comment, such as "...Kf7" in "Threatening ...Kf7".
 */
export interface MoveRefSegment {
  kind: 'moveRef'
  text: string
  san: string
  /**
   * Node whose position the move is played from
   */
  fromNodeId: string
  /**
   * Side that plays the referenced move
   */
  side: 'w' | 'b'
  legal: boolean
}
export interface SquareRefSegment {
  kind: 'squareRef'
  text: string
  square: string
}
export interface MoveNode {
  id: string
  /**
   * Half-moves from the start position; the root is 0
   */
  ply: number
  /**
   * Empty for the root
   */
  san: string
  /**
   * Empty for the root
   */
  uci: string
  fenAfter: string
  nags: number[]
  preComment: TextBlock[]
  comment: TextBlock[]
  annotations: (ArrowAnnotation | SquareAnnotation)[]
  /**
   * children[0] is the main continuation, the rest are variations
   */
  children: MoveNode[]
  /**
   * Printed in bold in the book (the game's main line)
   */
  isMainLine: boolean
  /**
   * A side line from the start position printed before the main line's first move, in the author's introduction
   */
  beforeMain?: boolean
}
export interface ArrowAnnotation {
  kind: 'arrow'
  from: string
  to: string
  style: 'threat' | 'idea' | 'prevented' | 'target' | 'good' | 'bad'
  source: AnnotationSource
}
export interface AnnotationSource {
  segmentIndex: number
  rule: string
}
export interface SquareAnnotation {
  kind: 'square'
  square: string
  style: 'threat' | 'idea' | 'prevented' | 'target' | 'good' | 'bad'
  source: AnnotationSource
}
/**
 * A part of the page that could not be turned into moves. The lesson keeps the text
 * as a comment on `node_id`, the last move read before it, and the app flags it.
 */
export interface ReadingNote {
  kind: 'illegalMove' | 'unanchoredLine' | 'noMainLine'
  nodeId: string
  message: string
  move: string | null
  sentence: string | null
  /**
   * Where the move that could not be read is in the page text
   */
  span?: TextSpan | null
}
/**
 * Where a move is printed in the page text (`PageReading.paragraphs`).
 */
export interface TextSpan {
  paragraph: number
  run: number
  start: number
  end: number
}
/**
 * The page text as it was read, in paragraphs of runs, and where each move of the
 * lesson is printed in it. Lets the user fix a misread move in the text and read the page
 * again (POST /reread) without reading the image again.
 */
export interface PageReading {
  paragraphs: TextRun[][]
  moves: MoveSpan[]
  /**
   * Absent in lessons saved before the check existed
   */
  turn?: TurnCheck | null
}
export interface TextRun {
  text: string
  bold: boolean
}
export interface MoveSpan {
  nodeId: string
  span: TextSpan
}
/**
 * Whether the book's moves fit the side to move (pipeline/turn.py).
 */
export interface TurnCheck {
  /**
   * The first main move as printed: "12...Bf3"
   */
  firstMove: string | null
  /**
   * The side the user confirmed was changed to fit the moves
   */
  switched: boolean
  /**
   * The other side, when the book's moves fit it better
   */
  suggested: ('w' | 'b') | null
}
/**
 * A move the text names that is not in the lesson's tree.
 */
export interface BookMove {
  number: number
  side: 'w' | 'b'
  san: string
  /**
   * Null when it could have come from more than one square
   */
  from: string | null
  to: string
}
export interface Group {
  id: string
  name: string
  createdAt: string
  order: number
}
