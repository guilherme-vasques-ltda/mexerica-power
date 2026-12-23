import { providerFailed, providerSocketError } from '../../provider-socket'

import { objectOf, parse } from './openai-live-messages'

import type { ProviderSocket } from '../../provider-socket'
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
