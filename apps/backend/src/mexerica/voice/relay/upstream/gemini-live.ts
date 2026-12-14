import { LIVE_MODELS, realtimeModelText, realtimeVoiceText } from '../../live-catalog'
import {
  connectProviderSocket,
  googleLiveTarget,
  openProviderSocket,
  providerFailed,
} from '../../provider-socket'

import {
  eventsOf,
  functionAnswer,
  geminiCloseError,
  goAwaySeconds,
  parseServerMessage,
  setupMessage,
  spokenTurn,
} from './gemini-live-messages'

import type { GeminiSetupChoice } from './gemini-live-messages'
import type { Upstream, UpstreamCloseReason, UpstreamEvent, UpstreamListener } from './types'
import type { OpenProviderSocket, ProviderSocket } from '../../provider-socket'
import type { Redacted } from '../redact'
import type { AppError } from '@/lib/errors'

export { geminiCloseError } from './gemini-live-messages'

const SETUP_TIMEOUT_MS = 15_000
const BUFFERED_AUDIO_SECONDS = 5
const DROP_LIMIT = 3
const DROP_WINDOW_MS = 10_000

export type GeminiLiveOptions = GeminiSetupChoice & {
  key: string
  /** Rate of the PCM16 frames given to `sendAudio`; the provider resamples it. */
  inputRate?: number
  onEvent: UpstreamListener
  open?: OpenProviderSocket
  /** Only for tests: the provider's address is `googleLiveTarget`'s. */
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
  private socket: LiveSocket | undefined
  private done = false
  private drops: number[] = []
  /** Set once the provider said it will end the connection. */
  private leaving: ReturnType<typeof setTimeout> | undefined
  /** Functions the model called and the server has not answered yet, by call id. */
  private readonly calls = new Map<string, string>()
  /** Every call id seen: a call repeated by the provider is answered once. */
  private readonly known = new Set<string>()
  private notes = 0
  private readonly mimeType: string
  private readonly bufferedLimit: number

  constructor(private readonly options: GeminiLiveOptions) {
    const rate = options.inputRate ?? 16_000

    this.mimeType = `audio/pcm;rate=${String(rate)}`
    this.bufferedLimit = Math.ceil((rate * 2 * BUFFERED_AUDIO_SECONDS * 4) / 3)
  }

  async start(): Promise<void> {
    this.socket = await this.connect()
  }

  sendAudio(pcm: Uint8Array): boolean {
    if (this.done || !this.socket) return false
    if ((this.socket.bufferedAmount ?? 0) > this.bufferedLimit) {
      this.dropped()

      return false
    }
    const audio = { data: Buffer.from(pcm).toString('base64'), mimeType: this.mimeType }

    this.socket.send(JSON.stringify({ realtimeInput: { audio } }))

    return true
  }

  endAudio(): void {
    if (this.done || !this.socket) return
    this.socket.send(JSON.stringify({ realtimeInput: { audioStreamEnd: true } }))
  }

  close(): void {
    this.finish('client')
  }

  instruct(text: Redacted): void {
    if (this.done || !this.socket) return
    this.socket.send(JSON.stringify(spokenTurn(text)))
  }

  /**
   * A note for the voice model. The first one under a function it called answers that call, so it
   * goes on talking; any other is a turn of its own, said (`commentary`) or kept in mind.
   */
  tell(text: Redacted, how: 'commentary' | 'thinking', delegationId: string | null) {
    if (this.done || !this.socket) return undefined
    const name = delegationId ? this.calls.get(delegationId) : undefined

    if (delegationId && name) {
      this.calls.delete(delegationId)
      this.socket.send(JSON.stringify(functionAnswer(delegationId, name, text)))
    } else this.socket.send(JSON.stringify(spokenTurn(text, how === 'commentary')))

    return `note-${String(++this.notes)}`
  }

  /** Remembers each function the model called, once, to answer it by its id. */
  private called(calls: { id?: unknown; name?: unknown }[]) {
    for (const { id, name } of calls) {
      if (typeof id !== 'string' || typeof name !== 'string' || this.known.has(id)) continue
      this.known.add(id)
      this.calls.set(id, name)
    }
  }

  /** The provider's `goAway`: the call is told, and ends when the time is up. */
  private goingAway(seconds: number) {
    if (this.leaving || this.done) return
    this.emit({ type: 'going', inSeconds: seconds })
    this.leaving = setTimeout(() => {
      this.finish('expired')
    }, seconds * 1000)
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
    clearTimeout(this.leaving)
    closeQuietly(this.socket)
    this.socket = undefined
    if (error) this.emit({ type: 'error', error })
    this.emit({ type: 'closed', reason })
  }

  private dropped() {
    const now = Date.now()

    this.drops = this.drops.filter((at) => now - at < DROP_WINDOW_MS)
    this.drops.push(now)
    if (this.drops.length > DROP_LIMIT) this.finish('dropped')
  }

  /** Opens the socket with the key in the header only, sends `setup`, waits for `setupComplete`. */
  private async connect(): Promise<LiveSocket> {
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

      socket.addEventListener('message', ({ data }) => {
        const message = parseServerMessage(data)

        if (!message || this.done) return
        if (!ready) {
          if (message.oversized) fail(providerFailed())
          else if (message.setupComplete !== undefined) {
            ready = true
            clearTimeout(timer)
            options.signal?.removeEventListener('abort', cancelled)
            resolve(socket)
          }

          return
        }
        if (message.oversized) {
          this.finish('provider', providerFailed())

          return
        }
        this.called(message.toolCall?.functionCalls ?? [])
        for (const event of eventsOf(message)) this.emit(event)
        if (message.goAway !== undefined) this.goingAway(goAwaySeconds(message.goAway))
      })
      socket.addEventListener('close', (event) => {
        const { code, reason } = event as { code?: unknown; reason?: unknown }

        if (ready && this.leaving) this.finish('expired')
        else if (ready) this.finish('provider', geminiCloseError(code, reason))
        else fail(geminiCloseError(code, reason))
      })
      socket.send(JSON.stringify(setupMessage(options)))
    })
  }
}

/**
 * Opens a Gemini Live session for one call: the key goes only in the `x-goog-api-key` header,
 * never in the URL, and a refused header is never retried another way. Resolves once the
 * provider confirmed the `setup`. Session resumption is never asked for, since it has the
 * provider keep the conversation, audio included; so after a `goAway` the call is warned and ends
 * when the time is up (`expired`), a dropped socket ends it with `provider`, and nothing
 * reconnects. Functions are declared only for a call the person let reach their Bot.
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
