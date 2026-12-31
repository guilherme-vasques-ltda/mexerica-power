// The bytes of one delivered file, from the short-lived address Capy gives for it.
import { pinnedFetch } from '@/lib/net/safe-outbound'

export type DownloadLimits = { totalMs: number; idleMs: number }

/** Within the server's own patience with a quiet request. */
export const DOWNLOAD_LIMITS: DownloadLimits = { totalMs: 90_000, idleMs: 20_000 }

export type Download = {
  body: ReadableStream<Uint8Array>
  /** The other side failed, was too slow or was cut: not where the bytes were going. */
  failed: () => boolean
  close: () => void
}

/**
 * https only, to a public address checked and pinned per call, with no credential and no
 * redirect, bounded in time as a whole and between chunks. Its errors never carry the address.
 */
export async function openDownload(
  address: string,
  fetch: typeof pinnedFetch = pinnedFetch,
  limits: DownloadLimits = DOWNLOAD_LIMITS,
): Promise<Download> {
  const stop = new AbortController()
  const total = setTimeout(() => stop.abort(), limits.totalMs)
  let broken = false
  const within = async <T>(pending: Promise<T>): Promise<T> => {
    let idle: ReturnType<typeof setTimeout> | undefined
    let onStop: (() => void) | undefined

    try {
      return await new Promise<T>((resolve, reject) => {
        const give = () => reject(new Error('The download took too long'))

        onStop = () => give()
        idle = setTimeout(give, limits.idleMs)
        stop.signal.addEventListener('abort', onStop, { once: true })
        if (stop.signal.aborted) give()
        pending.then(resolve, () => reject(new Error('The download failed')))
      })
    } finally {
      clearTimeout(idle)
      if (onStop) stop.signal.removeEventListener('abort', onStop)
    }
  }
  const end = () => {
    clearTimeout(total)
    stop.abort()
  }

  try {
    if (new URL(address).protocol !== 'https:') throw new Error('Not https')
    const response = await within(fetch(address, { signal: stop.signal, publicOnly: true }))

    if (response.status !== 200 || !response.body) {
      void response.body?.cancel().catch(() => undefined)
      throw new Error('Refused')
    }
    const reader = response.body.getReader()
    const body = new ReadableStream<Uint8Array>({
      async pull(controller) {
        try {
          const { done, value } = await within(reader.read())

          if (done) controller.close()
          else controller.enqueue(value)
        } catch (error) {
          broken = true
          void reader.cancel().catch(() => undefined)
          controller.error(error)
        }
      },
      cancel: () => reader.cancel().catch(() => undefined),
    })

    return {
      body,
      failed: () => broken,
      close: () => {
        void reader.cancel().catch(() => undefined)
        end()
      },
    }
  } catch {
    end()
    throw new Error('The download failed')
  }
}
