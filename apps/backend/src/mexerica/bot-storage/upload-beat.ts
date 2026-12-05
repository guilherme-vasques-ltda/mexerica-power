import { storageFiles } from './store'

/** How often a running upload says it is alive; the clean-up waits many beats before dropping it. */
export const UPLOAD_BEAT_MS = 5 * 60 * 1000

/** No upload publishes later than this after its file was created, however its process paused. */
export const UPLOAD_MAX_MS = 6 * 60 * 60 * 1000

/** Past this, no writer of the file can still publish: the clean-up's last look waits for it. */
export const writerDeadline = (file: { createdAt: Date }) =>
  file.createdAt.getTime() + UPLOAD_MAX_MS + UPLOAD_BEAT_MS

/**
 * Keeps an upload's record fresh while its writer runs, so the clean-up never drops one whose
 * bytes can still be published. A beat that cannot reach the record, or finds it no longer
 * uploading, stops the body: a writer that cannot say it is alive publishes nothing. Neither does
 * one past its time, read on the wall clock at every chunk, so a paused process sees it on waking.
 */
export function keepAlive(
  file: { _id: string; createdAt: Date },
  clock: () => Date,
  every = UPLOAD_BEAT_MS,
) {
  const lost = new AbortController()
  const deadline = file.createdAt.getTime() + UPLOAD_MAX_MS
  const inTime = () => {
    if (clock().getTime() >= deadline) lost.abort(new Error('The upload ran out of time'))
    lost.signal.throwIfAborted()
  }
  const timer = setInterval(() => {
    if (clock().getTime() >= deadline) return lost.abort(new Error('The upload ran out of time'))
    storageFiles()
      .updateOne({ _id: file._id, state: 'uploading' }, { $set: { updatedAt: clock() } })
      .then(
        (beat) => {
          if (beat.matchedCount !== 1) lost.abort(new Error('The upload lost its record'))
        },
        (error: unknown) => lost.abort(error),
      )
  }, every)

  timer.unref()

  // One listener per read, gone once it settles, so a long body holds nothing per chunk.
  const unlessLost = <T>(pending: Promise<T>) =>
    new Promise<T>((resolve, reject) => {
      const stop = () =>
        reject(
          lost.signal.reason instanceof Error
            ? lost.signal.reason
            : new Error('The upload stopped'),
        )

      if (lost.signal.aborted) return stop()
      lost.signal.addEventListener('abort', stop, { once: true })
      pending.then(resolve, reject).finally(() => lost.signal.removeEventListener('abort', stop))
    })

  return {
    stop: () => clearInterval(timer),
    signal: lost.signal,
    guard: (body: ReadableStream<Uint8Array>) => {
      const reader = body.getReader()

      return new ReadableStream<Uint8Array>({
        async pull(controller) {
          try {
            inTime()
            const { done, value } = await unlessLost(reader.read())

            inTime()

            if (!done) return controller.enqueue(value)
            // The provider holds the last bytes until the body ends here: before they go, the
            // record says so, and a clean-up that finds it can never know whether they landed.
            const marked = await storageFiles().updateOne(
              { _id: file._id, state: 'uploading' },
              { $set: { sending: true } },
            )

            if (marked.matchedCount !== 1) throw new Error('The upload lost its record')
            inTime()
            controller.close()
          } catch (error) {
            await reader.cancel().catch(() => {})
            controller.error(error)
          }
        },
        cancel: (reason) => reader.cancel(reason),
      })
    },
  }
}
