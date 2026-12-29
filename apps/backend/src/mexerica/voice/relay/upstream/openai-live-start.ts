import {
  connectProviderSocket,
  openaiLiveTarget,
  openProviderSocket,
  providerFailed,
  providerSocketError,
} from '../../provider-socket'

import { objectOf, parse, sessionStart } from './openai-live-messages'

import type { SaidBefore } from '../call-history'
import type { UpstreamListener } from './types'
import type { OpenProviderSocket, ProviderSocket } from '../../provider-socket'
import type { AppError } from '@/lib/errors'

export type LiveSocket = ProviderSocket & { bufferedAmount?: number; terminate?: () => void }

export const closeQuietly = (socket: ProviderSocket) => {
  try {
    socket.close()
  } catch {
    // already closed
  }
}

/**
 * Leaves a session whose connection stalled: the provider is asked to end it, should the line come
 * back, and the socket is cut if it has not closed by then.
 */
export function abandon(socket: LiveSocket, waitMs: number) {
  try {
    socket.send(JSON.stringify({ type: 'session.close' }))
  } catch {
    // already closed
  }
  closeQuietly(socket)
  setTimeout(() => socket.terminate?.(), waitMs).unref()
}

/** Waits for `session.started`: the microphone goes to the provider only after it. */
export function started(
  socket: LiveSocket,
  timeoutMs: number,
  signal?: AbortSignal,
): Promise<Date | undefined> {
  return new Promise((resolve, reject) => {
    let settled = false
    const fail = (error: AppError) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      signal?.removeEventListener('abort', cancelled)
      closeQuietly(socket)
      reject(error)
    }
    const cancelled = () => {
      fail(providerFailed())
    }
    const timer = setTimeout(cancelled, timeoutMs)

    if (signal?.aborted) cancelled()
    signal?.addEventListener('abort', cancelled, { once: true })

    socket.addEventListener('message', ({ data }) => {
      const event = settled ? undefined : parse(data)

      if (event?.oversized) fail(providerFailed())
      else if (event?.type === 'error') fail(providerSocketError(event))
      else if (event?.type === 'session.closed') fail(providerFailed())
      else if (event?.type === 'session.started') {
        settled = true
        clearTimeout(timer)
        signal?.removeEventListener('abort', cancelled)
        const expires = objectOf(event.session)?.expires_at

        resolve(typeof expires === 'number' ? new Date(expires * 1000) : undefined)
      }
    })
    socket.addEventListener('close', () => {
      fail(providerFailed())
    })
  })
}

const START_TIMEOUT_MS = 15_000

export type OpenAILiveOptions = {
  key: string
  model: string
  voice: string
  /** Fixed server text only; never the person's, the Bot's or the chat's words. */
  instructions: string | Promise<string>
  /** What was said in this same call before its last session was lost, already redacted. */
  before?: SaidBefore[]
  authorize?: () => Promise<void>
  onEvent: UpstreamListener
  open?: OpenProviderSocket
  timeoutMs?: number
  signal?: AbortSignal
}

/** Recheck a reopening before sending its text and before releasing audio. */
export async function openLiveSession(options: OpenAILiveOptions) {
  const timeoutMs = options.timeoutMs ?? START_TIMEOUT_MS
  const socket: LiveSocket = await connectProviderSocket(
    options.open ?? openProviderSocket,
    openaiLiveTarget(options.key),
    timeoutMs,
    options.signal,
  )
  const ready = started(socket, timeoutMs, options.signal)

  // The socket opens while they are put together; one that fails meanwhile ends the wait.
  const instructions = await Promise.race([
    Promise.resolve(options.instructions).then(async (value) => {
      await options.authorize?.()

      return value
    }),
    ready.then(() => ''),
  ])

  try {
    socket.send(JSON.stringify(sessionStart({ ...options, instructions })))
  } catch {
    closeQuietly(socket)
    throw providerFailed()
  }
  const expiresAt = await ready

  try {
    await options.authorize?.()
  } catch (error) {
    closeQuietly(socket)
    throw error
  }

  return { socket, expiresAt }
}
