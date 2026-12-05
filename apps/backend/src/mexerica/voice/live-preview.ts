import { AppError } from '@/lib/errors'

/** The few socket calls a live preview needs; the server's own WebSocket in production. */
export type PreviewSocket = {
  send: (data: string) => void
  close: () => void
  addEventListener: (type: string, listener: (event: { data?: unknown }) => void) => void
}

export type OpenPreviewSocket = (url: string, headers: Record<string, string>) => PreviewSocket

export const openPreviewSocket: OpenPreviewSocket = (url, headers) =>
  new WebSocket(url, { headers } as unknown as string[])

/** Live models speak 16-bit mono PCM at this rate. */
export const LIVE_PREVIEW_RATE = 24_000

const LIVE_PREVIEW_TIMEOUT_MS = 30_000

const failed = () =>
  new AppError(502, 'voice_provider_unreachable', 'The voice provider could not be reached')

const doubted = new WeakSet<object>()

/**
 * Whether a failed live preview left the key in doubt: the provider's socket said so in an event,
 * which is not the provider's HTTP 401. The saved key is never marked from it alone; the caller
 * asks the provider over HTTP and marks the key only on a 401 there.
 */
export const previewDoubtsKey = (error: unknown) =>
  typeof error === 'object' && error !== null && doubted.has(error)

function providerError(event: { error?: { code?: unknown; type?: unknown } }): AppError {
  const code = typeof event.error?.code === 'string' ? event.error.code : ''

  if (code === 'invalid_api_key' || event.error?.type === 'invalid_request_error_auth') {
    const error = failed()

    doubted.add(error)

    return error
  }
  if (code === 'rate_limit_exceeded' || code === 'insufficient_quota') {
    return new AppError(429, 'voice_provider_limited', 'The voice provider is limiting requests')
  }
  if (code === 'model_not_found') {
    return new AppError(
      422,
      'voice_model_unavailable',
      'This model is not available for live calls',
    )
  }

  return failed()
}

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
 */
export function speakWithLiveModel(
  open: OpenPreviewSocket,
  key: string,
  choice: { model: string; voice: string; sentence: string },
  maxBytes: number,
): Promise<Uint8Array> {
  return new Promise((resolve, reject) => {
    let socket: PreviewSocket
    const parts: Uint8Array[] = []
    let size = 0
    let settled = false
    const finish = (outcome: Uint8Array | AppError) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      try {
        socket?.close()
      } catch {
        // already closed
      }
      if (outcome instanceof AppError) reject(outcome)
      else resolve(outcome)
    }
    const timer = setTimeout(() => {
      finish(failed())
    }, LIVE_PREVIEW_TIMEOUT_MS)

    try {
      socket = open(`wss://api.openai.com/v1/realtime?model=${encodeURIComponent(choice.model)}`, {
        Authorization: `Bearer ${key}`,
      })
    } catch {
      finish(failed())

      return
    }
    socket.addEventListener('open', () => {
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
    socket.addEventListener('message', ({ data }) => {
      if (typeof data !== 'string') return
      if (data.length > maxBytes) {
        finish(failed())

        return
      }
      let event: {
        type?: unknown
        delta?: unknown
        response?: { status?: unknown }
        error?: { code?: unknown; type?: unknown }
      }

      try {
        event = JSON.parse(data) as typeof event
      } catch {
        return
      }
      if (event.type === 'error') {
        finish(providerError(event))

        return
      }
      if (
        (event.type === 'response.output_audio.delta' || event.type === 'response.audio.delta') &&
        typeof event.delta === 'string'
      ) {
        if (size + 44 + Math.floor((event.delta.length * 3) / 4) > maxBytes) {
          finish(failed())

          return
        }
        const chunk = Uint8Array.from(Buffer.from(event.delta, 'base64'))

        size += chunk.byteLength
        parts.push(chunk)

        return
      }
      if (event.type === 'response.done') {
        if (event.response?.status !== 'completed' || size === 0) {
          finish(failed())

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
      finish(failed())
    })
    socket.addEventListener('close', () => {
      finish(failed())
    })
  })
}
