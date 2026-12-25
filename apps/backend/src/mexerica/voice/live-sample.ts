import { providerFailed, socketText } from './provider-socket'
import { pcmToWav } from './pcm-to-wav'

import type { ProviderSocket } from './provider-socket'

/** Live models speak 16-bit mono PCM at this rate. */
export const LIVE_PREVIEW_RATE = 24_000

/** The longest a sample may take once the socket is open. */
const LIVE_PREVIEW_CEILING_MS = 15_000
/** A sample that has not started to sound by now fails, as the model may not speak at all. */
const LIVE_PREVIEW_FIRST_AUDIO_MS = 6_000

export type LiveEvent = Record<string, unknown>

export const record = (value: unknown): LiveEvent | undefined =>
  typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as LiveEvent)
    : undefined

/** A socket message as an event object, or nothing when it is not JSON or not an object. */
export function parseEvent(text: string): LiveEvent | undefined {
  try {
    return record(JSON.parse(text))
  } catch {
    return undefined
  }
}

/** One sample being gathered: audio pieces held in memory until it ends once. */
type Sample = {
  /** Adds a base64 PCM piece; past the cap the sample fails instead. */
  add: (base64: string) => void
  /** Ends with the audio so far as WAV, or as a failure when there is none. */
  end: () => void
  fail: (error: Error) => void
  send: (event: object) => void
  /** Runs `run` after `ms` unless the sample has ended; returns the cancel. */
  after: (ms: number, run: () => void) => () => void
}

/**
 * Gathers one sample from an open live socket. A failure, the person giving up, the ceiling with
 * no audio or the socket closing first closes the socket; on success the caller closes it in its
 * provider's way. The provider's words are never read.
 */
export function gatherSample(
  socket: ProviderSocket,
  maxBytes: number,
  signal: AbortSignal | undefined,
  handle: (event: LiveEvent, sample: Sample) => void,
): { sample: Sample; done: Promise<Uint8Array> } {
  const parts: Uint8Array[] = []
  const timers = new Set<ReturnType<typeof setTimeout>>()
  let size = 0
  let settled = false
  const { promise: done, resolve, reject } = Promise.withResolvers<Uint8Array>()
  const finish = (outcome: Uint8Array | Error) => {
    if (settled) return
    settled = true
    for (const timer of timers) clearTimeout(timer)
    signal?.removeEventListener('abort', cancelled)
    if (!(outcome instanceof Error)) {
      resolve(outcome)

      return
    }
    try {
      socket.close()
    } catch {
      // already closed
    }
    reject(outcome)
  }
  const cancelled = () => finish(providerFailed())
  const sample: Sample = {
    add: (base64) => {
      if (size + 44 + Math.floor((base64.length * 3) / 4) > maxBytes) {
        finish(providerFailed())

        return
      }
      const piece = Buffer.from(base64, 'base64')

      size += piece.byteLength
      parts.push(piece)
    },
    end: () =>
      finish(size === 0 ? providerFailed() : pcmToWav(Buffer.concat(parts), LIVE_PREVIEW_RATE)),
    fail: finish,
    send: (event) => {
      if (settled) return
      try {
        socket.send(JSON.stringify(event))
      } catch {
        finish(providerFailed())
      }
    },
    after: (ms, run) => {
      const timer = setTimeout(() => {
        timers.delete(timer)
        run()
      }, ms)

      timers.add(timer)

      return () => {
        clearTimeout(timer)
        timers.delete(timer)
      }
    },
  }

  sample.after(LIVE_PREVIEW_CEILING_MS, sample.end)
  sample.after(LIVE_PREVIEW_FIRST_AUDIO_MS, () => {
    if (size === 0) finish(providerFailed())
  })
  if (signal?.aborted) cancelled()
  else signal?.addEventListener('abort', cancelled, { once: true })
  socket.addEventListener('message', ({ data }) => {
    const text = socketText(data)

    if (settled || text === undefined) return
    if (text.length > maxBytes) {
      finish(providerFailed())

      return
    }
    const event = parseEvent(text)

    if (event) handle(event, sample)
  })
  socket.addEventListener('error', () => finish(providerFailed()))
  socket.addEventListener('close', () => finish(providerFailed()))

  return { sample, done }
}
