import { AppError } from '@/lib/errors'

import {
  connectProviderSocket,
  openaiLiveTarget,
  openProviderSocket,
  providerFailed,
  providerSocketError,
  socketText,
} from '../../provider-socket'

import type { Upstream, UpstreamCloseReason, UpstreamEvent, UpstreamListener } from './types'
import type { OpenProviderSocket, ProviderSocket } from '../../provider-socket'

const START_TIMEOUT_MS = 15_000
/** How long a closing session may take to confirm, with its final billed seconds. */
const CLOSE_WAIT_MS = 5_000
const RATE = 24_000
const QUEUED_AUDIO_SECONDS = 5
const DROP_LIMIT = 3
const DROP_WINDOW_MS = 10_000

/** A provider message larger than this ends the call: GPT-Live's audio pieces are far smaller. */
export const OPENAI_LIVE_FRAME_MAX = 1024 * 1024
/** Event ids remembered to drop a repeated event. */
const SEEN_MAX = 512

/** Events the relay reads or knowingly skips; anything else is counted and skipped too. */
const SKIPPED = new Set([
  'info',
  'session.instructions.appended',
  'session.thinking.appended',
  'session.commentary.appended',
  'session.input_audio.muted',
  'session.input_audio.unmuted',
  'session.updated',
  'session.resumed',
  'session.paused',
  'response.event',
])

export type OpenAILiveOptions = {
  key: string
  model: string
  voice: string
  /** Fixed server text only; never the person's, the Bot's or the chat's words. */
  instructions: string
  onEvent: UpstreamListener
  open?: OpenProviderSocket
  timeoutMs?: number
  signal?: AbortSignal
}

type LiveSocket = ProviderSocket & { bufferedAmount?: number }
type Event = Record<string, unknown>

const objectOf = (value: unknown): Event | undefined =>
  typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Event)
    : undefined

function parse(data: unknown): Event | undefined {
  const text = socketText(data)

  if (text === undefined) return undefined
  if (text.length > OPENAI_LIVE_FRAME_MAX) return { oversized: true }
  try {
    return objectOf(JSON.parse(text))
  } catch {
    return undefined
  }
}

/** The one `session.start` a call sends: fixed by the server, never stored by OpenAI. */
export const sessionStart = (
  options: Pick<OpenAILiveOptions, 'model' | 'voice' | 'instructions'>,
) => ({
  type: 'session.start',
  session: {
    model: options.model,
    instructions: options.instructions,
    audio: { format: { type: 'audio/pcm', rate: RATE }, output: { voice: options.voice } },
    delegation: { type: 'client', acknowledgement_delay_ms: 800 },
    store: false,
  },
})

const closeQuietly = (socket: ProviderSocket) => {
  try {
    socket.close()
  } catch {
    // already closed
  }
}

class OpenAILiveSession implements Upstream {
  expiresAt?: Date
  /** Events that were neither read nor knowingly skipped; only counted. */
  unknownEvents = 0
  private done = false
  private closing = false
  private muted = false
  private drops: number[] = []
  private readonly seen = new Set<string>()
  private closeTimer: ReturnType<typeof setTimeout> | undefined

  constructor(
    private readonly socket: LiveSocket,
    private readonly onEvent: UpstreamListener,
  ) {}

  sendAudio(pcm: Uint8Array): boolean {
    if (this.done || this.closing) return false
    if ((this.socket.bufferedAmount ?? 0) > Math.ceil((RATE * 2 * QUEUED_AUDIO_SECONDS * 4) / 3)) {
      this.dropped()

      return false
    }
    if (this.muted) {
      this.muted = false
      this.send({ type: 'session.input_audio.unmute' })
    }
    this.send({ type: 'session.input_audio.append', audio: Buffer.from(pcm).toString('base64') })

    return true
  }

  endAudio(): void {
    if (this.done || this.closing || this.muted) return
    this.muted = true
    this.send({ type: 'session.input_audio.mute' })
  }

  /** `session.close`, then up to 5 s for `session.closed` and its final seconds, then the socket. */
  close(): void {
    if (this.done || this.closing) return
    this.closing = true
    this.closeTimer = setTimeout(() => {
      this.finish('client')
    }, CLOSE_WAIT_MS)
    this.send({ type: 'session.close' })
  }

  listen() {
    this.socket.addEventListener('message', ({ data }) => {
      if (this.done) return
      const event = parse(data)

      if (event?.oversized) this.finish('provider', providerFailed())
      else if (event) this.onMessage(event)
    })
    this.socket.addEventListener('close', () => {
      this.finish(this.closing ? 'client' : 'provider', this.closing ? undefined : providerFailed())
    })
  }

  private onMessage(event: Event) {
    const id = event.event_id

    if (typeof id === 'string') {
      if (this.seen.has(id)) return
      this.seen.add(id)
      if (this.seen.size > SEEN_MAX) this.seen.delete(this.seen.values().next().value ?? '')
    }
    const type = typeof event.type === 'string' ? event.type : ''

    if (type === 'session.output_audio.delta') {
      if (typeof event.delta === 'string')
        this.emit({ type: 'audio', pcm: Buffer.from(event.delta, 'base64') })
    } else if (
      type === 'session.input_transcript.delta' ||
      type === 'session.output_transcript.delta'
    ) {
      if (typeof event.delta === 'string') {
        const speaker = type === 'session.input_transcript.delta' ? 'person' : 'operator'

        this.emit({ type: 'transcript', speaker, text: event.delta })
      }
    } else if (type === 'session.usage.updated') {
      this.usage(event)
    } else if (type === 'session.closed') {
      this.usage(event)
      this.finish(this.closing ? 'client' : 'provider')
    } else if (type === 'error') {
      this.finish('provider', providerSocketError(event))
    } else if (
      !SKIPPED.has(type) &&
      !/^(?:transport|decision|session\.output_audio\.fixture)\./u.test(type)
    ) {
      this.unknownEvents++
    }
  }

  private usage(event: Event) {
    const seconds = objectOf(event.usage)?.seconds

    if (typeof seconds === 'number' && Number.isFinite(seconds) && seconds >= 0)
      this.emit({ type: 'usage', seconds })
  }

  private send(event: object) {
    try {
      this.socket.send(JSON.stringify(event))
    } catch {
      this.finish('provider', providerFailed())
    }
  }

  private dropped() {
    const now = Date.now()

    this.drops = this.drops.filter((at) => now - at < DROP_WINDOW_MS)
    this.drops.push(now)
    if (this.drops.length > DROP_LIMIT) this.finish('dropped')
  }

  private emit(event: UpstreamEvent) {
    try {
      this.onEvent(event)
    } catch {
      // the relay's listener must not break the provider socket
    }
  }

  private finish(reason: UpstreamCloseReason, error?: AppError) {
    if (this.done) return
    this.done = true
    clearTimeout(this.closeTimer)
    closeQuietly(this.socket)
    if (error) this.emit({ type: 'error', error })
    this.emit({ type: 'closed', reason })
  }
}

/** Waits for `session.started`: the microphone goes to the provider only after it. */
function started(socket: LiveSocket, timeoutMs: number): Promise<Date | undefined> {
  return new Promise((resolve, reject) => {
    let settled = false
    const fail = (error: AppError) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      closeQuietly(socket)
      reject(error)
    }
    const timer = setTimeout(() => {
      fail(providerFailed())
    }, timeoutMs)

    socket.addEventListener('message', ({ data }) => {
      const event = settled ? undefined : parse(data)

      if (event?.oversized) fail(providerFailed())
      else if (event?.type === 'error') fail(providerSocketError(event))
      else if (event?.type === 'session.closed') fail(providerFailed())
      else if (event?.type === 'session.started') {
        settled = true
        clearTimeout(timer)
        const expires = objectOf(event.session)?.expires_at

        resolve(typeof expires === 'number' ? new Date(expires * 1000) : undefined)
      }
    })
    socket.addEventListener('close', () => {
      fail(providerFailed())
    })
  })
}

/**
 * Opens a GPT-Live session for one call: the key only in the `Authorization` header of the
 * socket to `/v1/live/sessions`, one fixed `session.start` with `store: false`, and nothing
 * that changes instructions or tools afterwards. Resolves once the provider confirmed the start.
 * Audio only: delegation is the client's and nothing is delegated yet. The provider's text is
 * never read; its errors become our codes. A failure while it opens may leave the key in doubt.
 */
export async function startOpenAILive(options: OpenAILiveOptions): Promise<Upstream> {
  const timeoutMs = options.timeoutMs ?? START_TIMEOUT_MS
  const socket: LiveSocket = await connectProviderSocket(
    options.open ?? openProviderSocket,
    openaiLiveTarget(options.key),
    timeoutMs,
    options.signal,
  )
  const ready = started(socket, timeoutMs)

  try {
    socket.send(JSON.stringify(sessionStart(options)))
  } catch {
    closeQuietly(socket)
    throw providerFailed()
  }
  const expiresAt = await ready
  const session = new OpenAILiveSession(socket, options.onEvent)

  session.expiresAt = expiresAt
  session.listen()

  return session
}
