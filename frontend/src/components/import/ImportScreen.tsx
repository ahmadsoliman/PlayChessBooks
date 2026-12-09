// SPDX-License-Identifier: GPL-3.0-or-later
import { useEffect, useMemo, useRef, useState } from 'react'
import {
  ApiError,
  downscale,
  ERROR_HELP,
  startExtract,
  waitForJob,
  type JobError,
  type JobStep,
} from '../../lib/api'
import { boardOnlyLesson, listGroups, saveLesson } from '../../lib/library'
import { navigate } from '../../lib/router'
import { setUnsaved, UNSAVED_ID } from '../../lib/unsaved'
import type { Group } from '../../types/lesson'
import { TopBar } from '../TopBar'

const STEPS: { step: JobStep; label: string }[] = [
  { step: 'layout', label: 'Finding the diagram' },
  { step: 'board', label: 'Reading the board' },
  { step: 'text', label: 'Reading the text' },
  { step: 'tree', label: 'Building the move tree' },
]

type Phase =
  | { kind: 'pick' }
  | { kind: 'working'; step: JobStep | null }
  | { kind: 'error'; error: JobError; startFen?: string }

const BUTTON = 'rounded-md border border-stone-300 bg-white px-4 py-2 text-sm hover:bg-stone-100'

export function ImportScreen() {
  const [file, setFile] = useState<File | null>(null)
  const [groups, setGroups] = useState<Group[]>([])
  const [groupId, setGroupId] = useState('')
  const [phase, setPhase] = useState<Phase>({ kind: 'pick' })
  const [dragOver, setDragOver] = useState(false)
  const abort = useRef<AbortController | null>(null)

  useEffect(() => {
    void listGroups().then(setGroups)
    return () => abort.current?.abort()
  }, [])
  const preview = useMemo(() => (file ? URL.createObjectURL(file) : null), [file])
  useEffect(() => () => void (preview && URL.revokeObjectURL(preview)), [preview])

  const pick = (f: File | undefined | null) => {
    if (f) {
      setFile(f)
      setPhase({ kind: 'pick' })
    }
  }

  const run = async () => {
    if (!file) return
    const ctrl = new AbortController()
    abort.current = ctrl
    setPhase({ kind: 'working', step: null })
    try {
      const jobId = await startExtract(await downscale(file))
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
      const err = e instanceof ApiError ? e : new ApiError('NETWORK', 'Could not reach the server.')
      setPhase({ kind: 'error', error: { code: err.code, message: err.message, detail: {} } })
    }
  }

  const cancel = () => {
    abort.current?.abort()
    setPhase({ kind: 'pick' })
  }

  const exploreBoard = (fen: string) => {
    setUnsaved(boardOnlyLesson(fen))
    navigate(`/lesson/${UNSAVED_ID}?mode=explore`)
  }

  return (
    <div className="min-h-dvh bg-stone-100 text-stone-900">
      <TopBar />
      <main className="mx-auto max-w-2xl p-4">
        <h1 className="text-xl font-bold">Import a book page</h1>
        <p className="mt-1 text-stone-600">
          One diagram per photo. Take it straight on, in good light, with the diagram and its text
          in view.
        </p>

        {phase.kind !== 'working' && (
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
              className={`mt-4 flex flex-col items-center gap-3 rounded-lg border-2 border-dashed p-6 text-center ${
                dragOver ? 'border-blue-400 bg-blue-50' : 'border-stone-300 bg-white'
              }`}
            >
              {preview ? (
                <img src={preview} alt="Selected page" className="max-h-72 rounded shadow" />
              ) : (
                <p className="text-stone-500">Drop a photo here, or</p>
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
                  className="rounded border border-stone-300 bg-white px-2 py-1.5"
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
                <select className="rounded border border-stone-300 bg-white px-2 py-1.5" disabled>
                  <option>Figurines, W/B marker, bold main line</option>
                </select>
              </label>
            </div>

            <button
              disabled={!file}
              onClick={run}
              className="mt-4 w-full rounded-md bg-stone-800 px-4 py-3 font-semibold text-white hover:bg-stone-700 disabled:opacity-40"
            >
              Read the page
            </button>
            <p className="mt-2 text-xs text-stone-500">
              The photo is sent to the server, read, and deleted right after. It may be sent to
              Google Gemini when the local reader can't read the text.
            </p>
          </>
        )}

        {phase.kind === 'working' && (
          <div className="mt-6 rounded-lg bg-white p-6 shadow-sm" aria-live="polite">
            <ol className="space-y-2">
              {STEPS.map((s, i) => {
                const current = STEPS.findIndex((x) => x.step === phase.step)
                const state = i < current ? 'done' : i === current ? 'now' : 'todo'
                return (
                  <li
                    key={s.step}
                    className={state === 'todo' ? 'text-stone-400' : 'text-stone-900'}
                    aria-current={state === 'now' ? 'step' : undefined}
                  >
                    {state === 'done' ? '✓' : state === 'now' ? '…' : '○'} {s.label}
                  </li>
                )
              })}
            </ol>
            <p className="mt-3 text-sm text-stone-500">This can take up to a minute.</p>
            <button className={`${BUTTON} mt-4`} onClick={cancel}>
              Cancel
            </button>
          </div>
        )}

        {phase.kind === 'error' && (
          <div role="alert" className="mt-6 rounded-lg border border-red-200 bg-red-50 p-4">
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
              <button className={BUTTON} onClick={run}>
                Try again
              </button>
              {phase.startFen && (
                <button className={BUTTON} onClick={() => exploreBoard(phase.startFen!)}>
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
