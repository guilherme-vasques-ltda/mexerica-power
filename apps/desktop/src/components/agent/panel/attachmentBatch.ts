import type { AttachmentReference } from '../../../mexerica/files/attachment-upload.ts'

type State = 'pending' | 'uploading' | 'confirming' | 'done' | 'cancelled' | 'failed' | 'removed'
type Entry = {
  path: string
  status: State
  percent: number | undefined
  controller?: AbortController
  reference?: AttachmentReference
}

type Options = {
  now?: () => number
  changed: () => void
  upload: (
    path: string,
    signal: AbortSignal,
    progress: (percent: number) => void,
  ) => Promise<AttachmentReference>
}

export function attachmentBatch(paths: string[], options: Options) {
  const entries = paths.map((path): Entry => ({ path, status: 'pending', percent: undefined }))
  const now = options.now ?? Date.now
  let resolve: (refs: AttachmentReference[]) => void = () => {}
  const finished = new Promise<AttachmentReference[]>((done) => {
    resolve = done
  })
  let running = 0
  let started = false
  let complete = false

  function pump() {
    if (!started || complete) return
    for (const entry of entries) {
      if (
        entry.status === 'done' &&
        entry.reference &&
        Date.parse(entry.reference.expiresAt) <= now()
      ) {
        entry.reference = undefined
        entry.status = 'failed'
      }
    }
    while (running < 4) {
      const entry = entries.find((candidate) => candidate.status === 'pending')

      if (!entry) break
      launch(entry)
    }
    options.changed()
    if (
      !running &&
      entries.every((entry) => entry.status === 'done' || entry.status === 'removed')
    ) {
      complete = true
      resolve(entries.flatMap((entry) => (entry.reference ? [entry.reference] : [])))
    }
  }

  function launch(entry: Entry) {
    const run = new AbortController()

    running++
    entry.controller = run
    entry.status = 'uploading'
    entry.percent = undefined
    void Promise.resolve()
      .then(() =>
        options.upload(entry.path, run.signal, (percent) => {
          if (run.signal.aborted || !Number.isFinite(percent)) return
          entry.percent = Math.max(entry.percent ?? 0, Math.min(100, Math.max(0, percent)))
          if (entry.percent === 100) entry.status = 'confirming'
          options.changed()
        }),
      )
      .then((ref) => {
        if (run.signal.aborted) {
          entry.status = 'cancelled'

          return
        }
        if (!Number.isFinite(Date.parse(ref.expiresAt)) || Date.parse(ref.expiresAt) <= now()) {
          entry.status = 'failed'

          return
        }
        entry.reference = ref
        entry.status = 'done'
      })
      .catch(() => {
        entry.status = run.signal.aborted ? 'cancelled' : 'failed'
      })
      .finally(() => {
        entry.controller = undefined
        running--
        pump()
      })
  }

  return {
    start: () => {
      if (!started) {
        started = true
        pump()
      }

      return finished
    },
    files: () => entries.map(({ path, status, percent }) => ({ path, status, percent })),
    cancel(index: number) {
      const entry = entries[index]

      if (!entry || complete) return
      if (entry.status === 'pending') {
        entry.status = 'cancelled'
        pump()
      } else if (entry.status === 'uploading') entry.controller?.abort()
    },
    retry(index: number) {
      const entry = entries[index]

      if (!entry || complete || (entry.status !== 'failed' && entry.status !== 'cancelled')) return
      entry.status = 'pending'
      entry.percent = undefined
      pump()
    },
    remove(index: number) {
      const entry = entries[index]

      if (!entry || complete || (entry.status !== 'failed' && entry.status !== 'cancelled')) return
      entry.status = 'removed'
      pump()
    },
  }
}
