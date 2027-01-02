// SPDX-License-Identifier: GPL-3.0-or-later
// /import/review: the board read from a photo or a PDF lesson, checked by the user before
// the text is read (PRD §22.3, §24.4).
import { useEffect } from 'react'
import { useImportFlow } from '../../hooks/useImportFlow'
import { pendingImport, returnPath, type ImportSource } from '../../lib/importSource'
import { navigate } from '../../lib/router'
import { Link, TopBar } from '../TopBar'
import { BUTTON, ImportError, ImportProgress, NoBoardNotice, ReviewStep } from './ImportFlow'
import { LessonImages, MoreParts } from './MoreParts'

export function ReviewScreen() {
  const source = pendingImport()
  // Nothing to review after a reload: the photo only lived in memory.
  useEffect(() => {
    if (!source) navigate('/import', true)
  }, [source])
  return source ? <Review source={source} /> : null
}

function Review({ source }: { source: ImportSource }) {
  const flow = useImportFlow(source)
  const { phase } = flow
  const origin = source.origin
  const back = returnPath(origin)

  return (
    <div className="min-h-dvh bg-canvas text-ink">
      <TopBar />
      <main
        className={`mx-auto px-4 pt-6 pb-10 sm:px-5 ${phase.kind === 'review' ? 'max-w-6xl' : 'max-w-2xl'}`}
      >
        <h1 className="font-book text-3xl font-semibold tracking-tight">
          {origin.kind === 'pdf' ? origin.title : 'Upload a book page'}
        </h1>
        <p className="mt-1 text-ink-soft">
          {origin.kind === 'pdf'
            ? `Page ${origin.page}`
            : 'One diagram per photo. Take it straight on, in good light, with the diagram and its text in view.'}
        </p>

        {phase.kind === 'reading-board' && (
          <div className="mt-6 flex flex-wrap items-center gap-4" aria-live="polite">
            <LessonImages preview={source.preview} parts={source.positionOnly ? [] : flow.more} />
            <p className="text-ink-soft">Reading the board…</p>
          </div>
        )}

        {phase.kind === 'no-board' && (
          <>
            <div className="mt-6">
              <LessonImages preview={source.preview} parts={source.positionOnly ? [] : flow.more} />
            </div>
            <NoBoardNotice
              misread={phase.misread}
              move1={phase.move1}
              onReadText={(fen) => void flow.readText(fen)}
              onSetUp={flow.setUp}
            />
          </>
        )}

        {phase.kind === 'review' && (
          <ReviewStep
            phase={phase}
            preview={source.preview}
            positionOnly={source.positionOnly}
            onEdit={flow.edit}
            onReadText={(fen) => void flow.readText(fen)}
            onOpen={flow.openBoard}
            onSolve={source.puzzle ? flow.openPuzzle : undefined}
            more={
              source.positionOnly ? undefined : (
                <MoreParts
                  parts={flow.more}
                  canAdd={origin.kind === 'photo'}
                  onChange={flow.setMore}
                />
              )
            }
          />
        )}

        {phase.kind === 'working' && (
          <>
            <div className="mt-6">
              <LessonImages preview={source.preview} parts={flow.more} />
            </div>
            <ImportProgress step={phase.step} onCancel={flow.cancel} />
          </>
        )}

        {phase.kind === 'error' && (
          <ImportError
            error={phase.error}
            startFen={phase.startFen}
            onRetry={() =>
              phase.startFen ? void flow.readText(phase.startFen) : void flow.readBoard()
            }
            onOpen={(fen) => flow.openBoard(fen, 'explore')}
          />
        )}

        {phase.kind !== 'working' && (
          <Link to={back} className={`${BUTTON} mt-4 inline-block`}>
            {origin.kind === 'pdf' ? 'Back to the book' : 'Choose another photo'}
          </Link>
        )}
      </main>
    </div>
  )
}
