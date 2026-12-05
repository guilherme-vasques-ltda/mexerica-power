import { storageFiles } from './store'

/** How often a running upload says it is alive; the clean-up waits many beats before dropping it. */
export const UPLOAD_BEAT_MS = 5 * 60 * 1000

/**
 * Keeps an upload's record fresh while its writer runs, so the clean-up never drops one whose
 * bytes can still be published. A beat that cannot reach the record, or finds it no longer
 * uploading, stops the body: a writer that cannot say it is alive publishes nothing.
 */
export function keepAlive(fileId: string, clock: () => Date, every = UPLOAD_BEAT_MS) {
  const lost = new AbortController()
  const timer = setInterval(() => {
    storageFiles()
      .updateOne({ _id: fileId, state: 'uploading' }, { $set: { updatedAt: clock() } })
      .then(
        (beat) => {
          if (beat.matchedCount !== 1) lost.abort(new Error('The upload lost its record'))
        },
        (error: unknown) => lost.abort(error),
      )
  }, every)

  timer.unref()

  const gone = new Promise<never>((_, reject) => {
    lost.signal.addEventListener('abort', () =>
      reject(
        lost.signal.reason instanceof Error ? lost.signal.reason : new Error('The upload stopped'),
      ),
    )
  })

  gone.catch(() => {})

  return {
    stop: () => clearInterval(timer),
    signal: lost.signal,
    guard: (body: ReadableStream<Uint8Array>) => {
      const reader = body.getReader()

      return new ReadableStream<Uint8Array>({
        async pull(controller) {
          try {
            lost.signal.throwIfAborted()
            const { done, value } = await Promise.race([reader.read(), gone])

            lost.signal.throwIfAborted()

            if (done) controller.close()
            else controller.enqueue(value)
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
