import { connectProviderSocket, providerFailed, providerSocketError } from './provider-socket'

import type { OpenProviderSocket } from './provider-socket'

/** Live models speak 16-bit mono PCM at this rate. */
export const LIVE_PREVIEW_RATE = 24_000

const LIVE_PREVIEW_TIMEOUT_MS = 30_000

/** A WAV file around raw 16-bit mono PCM, so every app can play it from memory. */
export function wavOf(pcm: Uint8Array, rate = LIVE_PREVIEW_RATE): Uint8Array {
  const wav = new Uint8Array(44 + pcm.byteLength)
  const view = new DataView(wav.buffer)
  const ascii = (at: number, text: string) => {
    for (let i = 0; i < text.length; i++) view.setUint8(at + i, text.charCodeAt(i))
  }

  ascii(0, 'RIFF')
  view.setUint32(4, 36 + pcm.byteLength, true)
  ascii(8, 'WAVE')
  ascii(12, 'fmt ')
  view.setUint32(16, 16, true)
  view.setUint16(20, 1, true)
  view.setUint16(22, 1, true)
  view.setUint32(24, rate, true)
  view.setUint32(28, rate * 2, true)
  view.setUint16(32, 2, true)
  view.setUint16(34, 16, true)
  ascii(36, 'data')
  view.setUint32(40, pcm.byteLength, true)
  wav.set(pcm, 44)

  return wav
}

/**
 * Has the picked live model say one sentence in the picked voice, the way it would on a call,
 * and returns it as WAV. The audio is only held in memory and the provider's words never read.
 * A failure while the socket opens leaves the key in doubt (see `connectProviderSocket`).
 */
export async function speakWithLiveModel(
  open: OpenProviderSocket,
  key: string,
  choice: { model: string; voice: string; sentence: string },
  maxBytes: number,
  signal?: AbortSignal,
): Promise<Uint8Array> {
  const socket = await connectProviderSocket(open, key, choice.model, undefined, signal)

  return new Promise((resolve, reject) => {
    const parts: Uint8Array[] = []
    let size = 0
    let settled = false
    const finish = (outcome: Uint8Array | Error) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      signal?.removeEventListener('abort', cancelled)
      try {
        socket.close()
      } catch {
        // already closed
      }
      if (outcome instanceof Error) reject(outcome)
      else resolve(outcome)
    }
    const timer = setTimeout(() => {
      finish(providerFailed())
    }, LIVE_PREVIEW_TIMEOUT_MS)
    const cancelled = () => finish(providerFailed())

    if (signal?.aborted) {
      cancelled()

      return
    }
    signal?.addEventListener('abort', cancelled, { once: true })

    socket.addEventListener('message', ({ data }) => {
      if (typeof data !== 'string') return
      if (data.length > maxBytes) {
        finish(providerFailed())

        return
      }
      let event: {
        type?: unknown
        delta?: unknown
        response?: { status?: unknown }
        error?: { code?: unknown; type?: unknown }
      }

      try {
        const parsed: unknown = JSON.parse(data)

        if (typeof parsed !== 'object' || parsed === null) return
        event = parsed as typeof event
      } catch {
        return
      }
      if (event.type === 'error') {
        finish(providerSocketError(event))

        return
      }
      if (
        (event.type === 'response.output_audio.delta' || event.type === 'response.audio.delta') &&
        typeof event.delta === 'string'
      ) {
        if (size + 44 + Math.floor((event.delta.length * 3) / 4) > maxBytes) {
          finish(providerFailed())

          return
        }
        const chunk = Uint8Array.from(Buffer.from(event.delta, 'base64'))

        size += chunk.byteLength
        parts.push(chunk)

        return
      }
      if (event.type === 'response.done') {
        if (event.response?.status !== 'completed' || size === 0) {
          finish(providerFailed())

          return
        }
        const pcm = new Uint8Array(size)
        let at = 0

        for (const part of parts) {
          pcm.set(part, at)
          at += part.byteLength
        }
        finish(wavOf(pcm))
      }
    })
    socket.addEventListener('error', () => {
      finish(providerFailed())
    })
    socket.addEventListener('close', () => {
      finish(providerFailed())
    })
    socket.send(
      JSON.stringify({
        type: 'session.update',
        session: {
          type: 'realtime',
          output_modalities: ['audio'],
          instructions:
            'Read the user text aloud exactly as written, in its language, warmly and naturally. Say nothing else.',
          audio: {
            output: {
              voice: choice.voice,
              format: { type: 'audio/pcm', rate: LIVE_PREVIEW_RATE },
            },
          },
        },
      }),
    )
    socket.send(
      JSON.stringify({
        type: 'conversation.item.create',
        item: {
          type: 'message',
          role: 'user',
          content: [{ type: 'input_text', text: choice.sentence }],
        },
      }),
    )
    socket.send(JSON.stringify({ type: 'response.create' }))
  })
}
