// SPDX-License-Identifier: GPL-3.0-or-later
import { useEffect, useMemo, useRef, useState } from 'react'
import {
  ApiError,
  downscale,
  ERROR_HELP,
  readBoard,
  startExtract,
  waitForJob,
  type JobError,
  type JobStep,
} from '../../lib/api'
import { parseFen, type EditorPosition } from '../../lib/boardEdit'
import { openPosition } from '../../lib/openPosition'
import { BoardEditor } from '../editor/BoardEditor'
import { listGroups, saveLesson } from '../../lib/library'
import { navigate } from '../../lib/router'
import type { Group } from '../../types/lesson'
import { TopBar } from '../TopBar'

// The board is read and reviewed first (PRD §22.3), so the job only reads the text.
const STEPS: { step: JobStep; label: string }[] = [
  { step: 'layout', label: 'Finding the text' },
  { step: 'text', label: 'Reading the text' },
  { step: 'tree', label: 'Building the move tree' },
]

type Phase =
  | { kind: 'pick' }
  | { kind: 'reading-board' }
  | { kind: 'review'; position: EditorPosition; unsure: string[]; sideKnown: boolean }
  | { kind: 'working'; step: JobStep | null }
  | { kind: 'error'; error: JobError; startFen?: string }

const toError = (e: unknown): JobError => {
  const err = e instanceof ApiError ? e : new ApiError('NETWORK', 'Could not reach the server.')
  return { code: err.code, message: err.message, detail: {} }
}

const BUTTON =
  'rounded-full border border-line bg-surface px-4 py-2 text-sm font-medium whitespace-nowrap hover:border-line-strong hover:bg-hover'

export function ImportScreen() {
  const [file, setFile] = useState<File | null>(null)
  const [groups, setGroups] = useState<Group[]>([])
  const [groupId, setGroupId] = useState('')
  const [phase, setPhase] = useState<Phase>({ kind: 'pick' })
  const [dragOver, setDragOver] = useState(false)
  const abort = useRef<AbortController | null>(null)
  const upload = useRef<Blob | null>(null)

  useEffect(() => {
    void listGroups().then(setGroups)
    return () => abort.current?.abort()
  }, [])
  const preview = useMemo(() => (file ? URL.createObjectURL(file) : null), [file])
  useEffect(() => () => void (preview && URL.revokeObjectURL(preview)), [preview])

  const pick = (f: File | undefined | null) => {
    if (f) {
      setFile(f)
      upload.current = null
      setPhase({ kind: 'pick' })
    }
  }

  /** Step 1: read the board only, then let the user review it. */
  const readFirst = async () => {
    if (!file) return
    setPhase({ kind: 'reading-board' })
    try {
      upload.current = upload.current ?? (await downscale(file))
      const board = await readBoard(upload.current)
      const position = parseFen(board.fen)
      if (!position) throw new ApiError('BOARD_INVALID', 'The board could not be read.')
      setPhase({
        kind: 'review',
        position,
        unsure: board.lowConfidence,
        sideKnown: board.sideKnown,
      })
    } catch (e) {
      setPhase({ kind: 'error', error: toError(e) })
    }
  }

  /** Step 2: read the text from the confirmed position. */
  const run = async (startFen: string) => {
    if (!file) return
    const ctrl = new AbortController()
    abort.current = ctrl
    setPhase({ kind: 'working', step: null })
    try {
      upload.current = upload.current ?? (await downscale(file))
      const jobId = await startExtract(upload.current, 'figurine-wb', startFen)
      const job = await waitForJob(
        jobId,
        (j) => !ctrl.signal.aborted && setPhase({ kind: 'working', step: j.step ?? null }),
        ctrl.signal,
      )
      if (job.status === 'done' && job.lesson) {
        const lesson = await saveLesson({ ...job.lesson, groupId: groupId || null })
        navigate(`/lesson/${lesson.id}`, true)
        return
      }
      setPhase({
        kind: 'error',
        error: job.error ?? { code: 'UNKNOWN', message: 'Something went wrong.', detail: {} },
        startFen: job.partial?.startFen,
      })
    } catch (e) {
      if (ctrl.signal.aborted) return
      setPhase({ kind: 'error', error: toError(e), startFen })
    }
  }

  const cancel = () => {
    abort.current?.abort()
    setPhase({ kind: 'pick' })
  }

  return (
    <div className="min-h-dvh bg-canvas text-ink">
      <TopBar />
      <main
        className={`mx-auto px-4 pt-6 pb-10 sm:px-5 ${phase.kind === 'review' ? 'max-w-6xl' : 'max-w-2xl'}`}
      >
        <h1 className="font-book text-3xl font-semibold tracking-tight">Import a book page</h1>
        <p className="mt-1 text-ink-soft">
          One diagram per photo. Take it straight on, in good light, with the diagram and its text
          in view.
        </p>

        {(phase.kind === 'pick' || phase.kind === 'error' || phase.kind === 'reading-board') && (
          <>
            <div
              data-testid="drop-zone"
              onDragOver={(e) => {
                e.preventDefault()
                setDragOver(true)
              }}
              onDragLeave={() => setDragOver(false)}
              onDrop={(e) => {
                e.preventDefault()
                setDragOver(false)
                pick(e.dataTransfer.files?.[0])
              }}
              className={`mt-4 flex flex-col items-center gap-3 rounded-2xl border-2 border-dashed p-8 text-center transition-colors ${
                dragOver ? 'border-ink bg-marker/20' : 'border-line bg-surface'
              }`}
            >
              {preview ? (
                <img
                  src={preview}
                  alt="Selected page"
                  className="max-h-72 rounded-lg shadow-lift"
                />
              ) : (
                <p className="text-ink-faint">Drop a photo here, or</p>
              )}
              <div className="flex flex-wrap justify-center gap-2">
                <label className={`${BUTTON} cursor-pointer`}>
                  Take a photo
                  <input
                    type="file"
                    accept="image/*"
                    capture="environment"
                    className="sr-only"
                    onChange={(e) => pick(e.target.files?.[0])}
                  />
                </label>
                <label className={`${BUTTON} cursor-pointer`}>
                  {file ? 'Choose another file' : 'Choose a file'}
                  <input
                    type="file"
                    accept="image/jpeg,image/png,image/webp,image/heic,image/heif"
                    className="sr-only"
                    aria-label="Page image"
                    onChange={(e) => pick(e.target.files?.[0])}
                  />
                </label>
              </div>
            </div>

            <div className="mt-4 flex flex-wrap items-center gap-4 text-sm">
              <label className="flex items-center gap-2">
                Group
                <select
                  value={groupId}
                  onChange={(e) => setGroupId(e.target.value)}
                  className="rounded-lg border border-line bg-surface px-2 py-1.5"
                >
                  <option value="">No group</option>
                  {groups.map((g) => (
                    <option key={g.id} value={g.id}>
                      {g.name}
                    </option>
                  ))}
                </select>
              </label>
              <label className="flex items-center gap-2">
                Book style
                <select className="rounded-lg border border-line bg-surface px-2 py-1.5" disabled>
                  <option>Figurines, W/B marker, bold main line</option>
                </select>
              </label>
            </div>

            <button
              disabled={!file || phase.kind === 'reading-board'}
              onClick={readFirst}
              className="mt-4 w-full rounded-full bg-primary font-semibold px-4 py-3 text-on-primary hover:bg-primary-hover disabled:opacity-40"
            >
              {phase.kind === 'reading-board' ? 'Reading the board…' : 'Read the page'}
            </button>
            <p className="mt-2 text-xs text-ink-faint">
              The photo is sent to the server, read, and deleted right after. It may be sent to
              Google Gemini when the local reader can't read the text.
            </p>
          </>
        )}

        {phase.kind === 'review' && (
          <section aria-label="Check the board" className="mt-4">
            <h2 className="font-book text-xl font-semibold">Check the board</h2>
            <p className="mb-3 text-ink-soft">
              Compare it with the photo and fix anything that was misread
              {phase.sideKnown ? '' : ', including who is to move'}. The moves in the text are read
              from this position.
            </p>
            {preview && (
              <details className="mb-3" open>
                <summary className="cursor-pointer text-sm text-ink-soft">Photo</summary>
                <img
                  src={preview}
                  alt="Your photo"
                  className="mt-2 max-h-80 rounded-lg shadow-lift"
                />
              </details>
            )}
            <BoardEditor
              value={phase.position}
              unsure={phase.unsure}
              onChange={(position) => setPhase({ ...phase, position })}
              actions={(fen) => (
                <>
                  <button
                    onClick={() => run(fen)}
                    className="rounded-full bg-primary font-semibold px-4 py-2 text-on-primary hover:bg-primary-hover"
                  >
                    Looks right, read the text
                  </button>
                  <button className={BUTTON} onClick={() => openPosition(fen, 'explore')}>
                    Just explore it
                  </button>
                  <button className={BUTTON} onClick={() => openPosition(fen, 'play')}>
                    Play vs computer
                  </button>
                </>
              )}
            />
            <button className={`${BUTTON} mt-3`} onClick={() => setPhase({ kind: 'pick' })}>
              Choose another photo
            </button>
          </section>
        )}

        {phase.kind === 'working' && (
          <div
            className="mt-6 rounded-2xl border border-line bg-surface p-6 shadow-lift"
            aria-live="polite"
          >
            <ol className="space-y-2">
              {STEPS.map((s, i) => {
                const current = STEPS.findIndex((x) => x.step === phase.step)
                const state = i < current ? 'done' : i === current ? 'now' : 'todo'
                return (
                  <li
                    key={s.step}
                    className={state === 'todo' ? 'text-ink-faint' : 'text-ink'}
                    aria-current={state === 'now' ? 'step' : undefined}
                  >
                    {state === 'done' ? '✓' : state === 'now' ? '…' : '○'} {s.label}
                  </li>
                )
              })}
            </ol>
            <p className="mt-3 text-sm text-ink-faint">This can take up to a minute.</p>
            <button className={`${BUTTON} mt-4`} onClick={cancel}>
              Cancel
            </button>
          </div>
        )}

        {phase.kind === 'error' && (
          <div role="alert" className="mt-6 rounded-2xl border border-red-200 bg-red-50 p-4">
            <p className="font-semibold text-red-900">{phase.error.message}</p>
            {ERROR_HELP[phase.error.code] && (
              <p className="mt-1 text-sm text-red-900">{ERROR_HELP[phase.error.code]}</p>
            )}
            {(phase.error.detail.line || phase.error.detail.sentence) && (
              <dl className="mt-2 text-sm text-red-950">
                {phase.error.detail.line && (
                  <>
                    <dt className="font-semibold">Line</dt>
                    <dd className="font-mono">{phase.error.detail.line}</dd>
                  </>
                )}
                {phase.error.detail.sentence && (
                  <>
                    <dt className="font-semibold">Text</dt>
                    <dd>{phase.error.detail.sentence}</dd>
                  </>
                )}
              </dl>
            )}
            <div className="mt-3 flex flex-wrap gap-2">
              <button
                className={BUTTON}
                onClick={() => (phase.startFen ? run(phase.startFen) : readFirst())}
              >
                Try again
              </button>
              {phase.startFen && (
                <button className={BUTTON} onClick={() => openPosition(phase.startFen!, 'explore')}>
                  Open the board in Explore
                </button>
              )}
            </div>
          </div>
        )}
      </main>
    </div>
  )
}
