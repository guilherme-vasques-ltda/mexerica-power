// A running copy of a move (MEP-180 S6) says it is alive, and stops once its row is no longer its.
import { createHash } from 'node:crypto'

import { storageMoveItems } from './store'
import { UPLOAD_MAX_MS } from './upload-beat'

import type { StorageMoveItem } from './types'

/** How often a running copy says it is alive; one silent for ten beats is taken up again. */
const MOVE_BEAT_MS = 60_000

export const MOVE_STALE_MS = 10 * MOVE_BEAT_MS

export const ours = (item: StorageMoveItem) => ({
  _id: item._id,
  state: 'copying' as const,
  attempt: item.attempt,
})

/**
 * Keeps the row fresh while the copy runs; a beat that finds the row no longer this attempt's
 * stops the body, as does the wall clock past the attempt's time, read at every chunk.
 */
export function heartbeat(item: StorageMoveItem, clock: () => Date) {
  const lost = new AbortController()
  const deadline = (item.startedAt ?? clock()).getTime() + UPLOAD_MAX_MS
  const inTime = () => {
    if (clock().getTime() >= deadline) lost.abort(new Error('The copy ran out of time'))
    lost.signal.throwIfAborted()
  }
  const timer = setInterval(() => {
    storageMoveItems()
      .updateOne(ours(item), { $set: { beatAt: clock() } })
      .then(
        (beat) => {
          if (beat.matchedCount !== 1) lost.abort(new Error('The copy lost its row'))
        },
        (error: unknown) => lost.abort(error),
      )
  }, MOVE_BEAT_MS)

  timer.unref()

  return {
    signal: lost.signal,
    stop: () => clearInterval(timer),
    guard: (body: ReadableStream<Uint8Array>) =>
      body.pipeThrough(
        new TransformStream<Uint8Array, Uint8Array>({
          transform(chunk, controller) {
            inTime()
            controller.enqueue(chunk)
          },
          flush: inTime,
        }),
      ),
  }
}

export async function sha256Of(body: ReadableStream<Uint8Array>) {
  const hash = createHash('sha256')
  let size = 0

  for await (const chunk of body as unknown as AsyncIterable<Uint8Array>) {
    size += chunk.byteLength
    hash.update(chunk)
  }

  return { size, sha256: hash.digest('hex') }
}
