import { AppError } from '@/lib/errors'

import { LIVE_MODELS, realtimeModelText, realtimeVoiceText } from '../../live-catalog'
import {
  connectProviderSocket,
  googleLiveTarget,
  openProviderSocket,
  providerFailed,
} from '../../provider-socket'

import {
  eventsOf,
  geminiCloseError,
  parseServerMessage,
  setupMessage,
} from './gemini-live-messages'

import type { GeminiSetupChoice, ServerMessage } from './gemini-live-messages'
import type { Upstream, UpstreamCloseReason, UpstreamEvent, UpstreamListener } from './types'
import type { OpenProviderSocket, ProviderSocket } from '../../provider-socket'

export { geminiCloseError } from './gemini-live-messages'

const SETUP_TIMEOUT_MS = 15_000
const QUEUED_AUDIO_SECONDS = 5
const DROP_LIMIT = 3
const DROP_WINDOW_MS = 10_000

export type GeminiLiveOptions = GeminiSetupChoice & {
  key: string
  /** Rate of the PCM16 frames given to `sendAudio`; the provider resamples it. */
  inputRate?: number
  onEvent: UpstreamListener
  open?: OpenProviderSocket
  /** Only for tests: the provider's address is \`googleLiveTarget\`'s. */
  url?: string
  timeoutMs?: number
  signal?: AbortSignal
}

type LiveSocket = ProviderSocket & { bufferedAmount?: number }

const closeQuietly = (socket: ProviderSocket | undefined) => {
  try {
    socket?.close()
  } catch {
    // already closed
  }
}

class GeminiLiveSession implements Upstream {
  private active: LiveSocket | undefined
  private leaving: LiveSocket | undefined
  private handle: string | undefined
  private swapping = false
  private done = false
  private pending: Uint8Array[] = []
  private pendingBytes = 0
  private drops: number[] = []
  private readonly mimeType: string
  private readonly queueLimit: number

  constructor(private readonly options: GeminiLiveOptions) {
    const rate = options.inputRate ?? 16_000

    this.mimeType = `audio/pcm;rate=${String(rate)}`
    this.queueLimit = rate * 2 * QUEUED_AUDIO_SECONDS
  }

  async start(): Promise<void> {
    this.active = await this.connect()
  }

  sendAudio(pcm: Uint8Array): boolean {
    if (this.done) return false
    if (this.swapping || !this.active) {
      this.queue(pcm)

      return true
    }

    return this.write(this.active, pcm)
  }

  endAudio(): void {
    if (this.done || this.swapping || !this.active) return
    this.active.send(JSON.stringify({ realtimeInput: { audioStreamEnd: true } }))
  }

  close(): void {
    this.finish('client')
  }

  private emit(event: UpstreamEvent) {
    try {
      this.options.onEvent(event)
    } catch {
      // the relay's listener must not break the provider socket
    }
  }

  private finish(reason: UpstreamCloseReason, error?: AppError) {
    if (this.done) return
    this.done = true
    this.pending = []
    this.pendingBytes = 0
    closeQuietly(this.leaving)
    closeQuietly(this.active)
    this.leaving = undefined
    this.active = undefined
    if (error) this.emit({ type: 'error', error })
    this.emit({ type: 'closed', reason })
  }

  private dropped() {
    const now = Date.now()

    this.drops = this.drops.filter((at) => now - at < DROP_WINDOW_MS)
    this.drops.push(now)
    if (this.drops.length > DROP_LIMIT) this.finish('dropped')
  }

  private write(socket: LiveSocket, pcm: Uint8Array): boolean {
    if ((socket.bufferedAmount ?? 0) > Math.ceil((this.queueLimit * 4) / 3)) {
      this.dropped()

      return false
    }
    const audio = { data: Buffer.from(pcm).toString('base64'), mimeType: this.mimeType }

    socket.send(JSON.stringify({ realtimeInput: { audio } }))

    return true
  }

  /** Holds the microphone while the session moves sockets, shedding the oldest past 5 s. */
  private queue(pcm: Uint8Array) {
    this.pending.push(pcm)
    this.pendingBytes += pcm.byteLength
    let shed = false

    while (this.pendingBytes > this.queueLimit && this.pending.length > 1) {
      this.pendingBytes -= this.pending.shift()?.byteLength ?? 0
      shed = true
    }
    if (shed) this.dropped()
  }

  private onMessage(socket: LiveSocket, message: ServerMessage) {
    const update = message.sessionResumptionUpdate

    if (update?.resumable === false) this.handle = undefined
    else if (typeof update?.newHandle === 'string' && update.newHandle) {
      this.handle = update.newHandle
    }
    for (const event of eventsOf(message)) this.emit(event)
    if (message.goAway !== undefined && socket === this.active) this.moveOn()
  }

  private onClose(socket: LiveSocket, code: unknown, reason: unknown) {
    if (socket === this.leaving) {
      this.leaving = undefined

      return
    }
    if (socket === this.active && !this.swapping) {
      this.finish('provider', geminiCloseError(code, reason))
    }
  }

  /** Opens one socket with the key in the header only, sends `setup`, waits for `setupComplete`. */
  private async connect(handle?: string): Promise<LiveSocket> {
    const { options } = this
    const timeoutMs = options.timeoutMs ?? SETUP_TIMEOUT_MS
    const target = googleLiveTarget(options.key)
    const socket: LiveSocket = await connectProviderSocket(
      options.open ?? openProviderSocket,
      { ...target, url: options.url ?? target.url },
      timeoutMs,
      options.signal,
    )

    return new Promise((resolve, reject) => {
      let ready = false
      const fail = (error: AppError) => {
        if (ready) return
        ready = true
        clearTimeout(timer)
        options.signal?.removeEventListener('abort', cancelled)
        closeQuietly(socket)
        reject(error)
      }
      const cancelled = () => {
        fail(providerFailed())
      }
      const timer = setTimeout(cancelled, timeoutMs)

      if (options.signal?.aborted) cancelled()
      options.signal?.addEventListener('abort', cancelled, { once: true })
      const live = () => socket === this.active || socket === this.leaving

      socket.addEventListener('message', ({ data }) => {
        const message = parseServerMessage(data)

        if (message?.oversized) {
          if (!ready) fail(providerFailed())
          else if (live()) this.finish('provider', providerFailed())
        } else if (message && !this.done) {
          if (ready) {
            if (live()) this.onMessage(socket, message)
          } else if (message.setupComplete !== undefined) {
            ready = true
            clearTimeout(timer)
            options.signal?.removeEventListener('abort', cancelled)
            resolve(socket)
          }
        }
      })
      socket.addEventListener('close', (event) => {
        const { code, reason } = event as { code?: unknown; reason?: unknown }

        if (ready) this.onClose(socket, code, reason)
        else fail(geminiCloseError(code, reason))
      })
      socket.send(JSON.stringify(setupMessage(options, handle)))
    })
  }

  /** `goAway`: continue on a new socket with the latest handle, or end when there is none. */
  private moveOn() {
    if (this.done || this.swapping) return
    if (!this.handle) {
      this.finish(
        'not_resumable',
        new AppError(502, 'voice_provider_not_resumable', 'The voice session could not continue'),
      )

      return
    }
    this.swapping = true
    this.leaving = this.active
    this.connect(this.handle).then(
      (socket) => {
        this.swapped(socket)
      },
      () => {
        this.finish(
          'resume_failed',
          new AppError(502, 'voice_provider_resume_failed', 'The voice session could not continue'),
        )
      },
    )
  }

  private swapped(socket: LiveSocket) {
    if (this.done) {
      closeQuietly(socket)

      return
    }
    this.swapping = false
    this.active = socket
    const queued = this.pending

    this.pending = []
    this.pendingBytes = 0
    for (const pcm of queued) this.write(socket, pcm)
    closeQuietly(this.leaving)
    this.leaving = undefined
  }
}

/**
 * Opens a Gemini Live session for one call: the key goes only in the `x-goog-api-key` header,
 * never in the URL, and a refused header is never retried another way. Resolves once the
 * provider confirmed the `setup`. On `goAway` the session moves to a new socket with the
 * latest resumption handle while the call goes on; when the provider last said it is not
 * resumable it ends with `not_resumable`. Audio only: no functions are declared yet.
 * A failure while it opens may leave the key in doubt (see `connectProviderSocket`).
 */
export async function startGeminiLive(options: GeminiLiveOptions): Promise<Upstream> {
  const session = new GeminiLiveSession({
    ...options,
    model: realtimeModelText('google', options.model) ?? LIVE_MODELS.google?.[0] ?? '',
    voice: realtimeVoiceText('google', options.voice),
  })

  await session.start()

  return session
}
