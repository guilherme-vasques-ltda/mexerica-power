import { randomUUID } from 'node:crypto'

import { AppError } from '@/lib/errors'

import { voiceOnly } from '../loudness'
import {
  connectProviderSocket,
  openaiLiveTarget,
  openProviderSocket,
  providerFailed,
  providerSocketError,
} from '../../provider-socket'

import {
  commandOf,
  OPENAI_LIVE_RATE,
  objectOf,
  offsets,
  parse,
  sessionStart,
  SKIPPED,
} from './openai-live-messages'
import { abandon, closeQuietly, started } from './openai-live-start'

import type { LiveEvent as Event, Note } from './openai-live-messages'
import type { LiveSocket } from './openai-live-start'
import type { SaidBefore } from '../call-history'
import type { Redacted } from '../redact'
import type { Upstream, UpstreamCloseReason, UpstreamEvent, UpstreamListener } from './types'
import type { OpenProviderSocket } from '../../provider-socket'

const START_TIMEOUT_MS = 15_000
/** How long a closing session may take to confirm, with its final billed seconds. */
const CLOSE_WAIT_MS = 5_000
const QUEUED_AUDIO_SECONDS = 5
/** Audio queued beyond this that does not move at all for this long is a stalled connection. */
const STALL_BYTES = 1_000
const STALL_MS = 1_500
const DROP_LIMIT = 3
const DROP_WINDOW_MS = 10_000
/** Event ids remembered to drop a repeated event. */
const SEEN_MAX = 512

export type OpenAILiveOptions = {
  key: string
  model: string
  voice: string
  /** Fixed server text only; never the person's, the Bot's or the chat's words. */
  instructions: string | Promise<string>
  /** What was said in this same call before its last session was lost, already redacted. */
  before?: SaidBefore[]
  onEvent: UpstreamListener
  open?: OpenProviderSocket
  timeoutMs?: number
  signal?: AbortSignal
}

class OpenAILiveSession implements Upstream {
  expiresAt?: Date
  /** Events that were neither read nor knowingly skipped; only counted. */
  unknownEvents = 0
  private done = false
  private closing = false
  private muted = false
  private drops: number[] = []
  /** What was queued after the last frame, and since when none of it left. */
  private queued = 0
  private stuckSince: number | undefined
  private readonly spoken = voiceOnly(OPENAI_LIVE_RATE)
  private readonly seen = new Set<string>()
  /** Adjustments the provider has not answered: refusing one never ends the call. */
  private readonly adjusting = new Set<string>()
  private closeTimer: ReturnType<typeof setTimeout> | undefined

  constructor(
    private readonly socket: LiveSocket,
    private readonly onEvent: UpstreamListener,
  ) {}

  sendAudio(pcm: Uint8Array): boolean {
    if (this.done || this.closing) return false
    if (this.stalled()) {
      this.finish('dropped')

      return false
    }
    if (
      (this.socket.bufferedAmount ?? 0) >
      Math.ceil((OPENAI_LIVE_RATE * 2 * QUEUED_AUDIO_SECONDS * 4) / 3)
    ) {
      this.dropped()

      return false
    }
    if (this.muted) {
      this.muted = false
      this.send({ type: 'session.input_audio.unmute' })
    }
    this.send({ type: 'session.input_audio.append', audio: Buffer.from(pcm).toString('base64') })
    this.queued = this.socket.bufferedAmount ?? 0

    return true
  }

  private stalled() {
    const queued = this.socket.bufferedAmount ?? 0

    if (queued <= STALL_BYTES || queued < this.queued) this.stuckSince = undefined
    else this.stuckSince ??= Date.now()

    return this.stuckSince !== undefined && Date.now() - this.stuckSince >= STALL_MS
  }

  endAudio(): void {
    if (this.done || this.closing || this.muted) return
    this.muted = true
    this.send({ type: 'session.input_audio.mute' })
  }

  readonly instruct = (text: Redacted) => this.tell(text, 'instructions', null)

  adjust(text: Redacted) {
    const id = this.tell(text, 'instructions', null)

    if (id) this.adjusting.add(id)

    return id
  }

  tell(text: Redacted, how: Note, delegationId: string | null) {
    if (this.done || this.closing) return undefined
    const id = `evt_${randomUUID()}`

    this.send({
      type: `session.${how}.append`,
      event_id: id,
      content: text,
      delegation_id: delegationId,
    })

    return id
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
      const pcm = Buffer.from(typeof event.delta === 'string' ? event.delta : '', 'base64')

      if (pcm.length > 0 && this.spoken(pcm)) this.emit({ type: 'audio', pcm })
    } else if (
      type === 'session.input_transcript.delta' ||
      type === 'session.output_transcript.delta'
    ) {
      if (typeof event.delta === 'string') {
        const speaker = type === 'session.input_transcript.delta' ? 'person' : 'operator'

        this.emit({ type: 'transcript', speaker, text: event.delta, ...offsets(event) })
      }
    } else if (type === 'session.delegation.created') {
      const delegation = objectOf(event.delegation)

      if (typeof delegation?.id === 'string')
        this.emit({ type: 'delegation', id: delegation.id, client: delegation.target === 'client' })
    } else if (type === 'session.commentary.appended' || type === 'session.thinking.appended') {
      if (typeof event.client_event_id === 'string')
        this.emit({ type: 'appended', clientEventId: event.client_event_id })
    } else if (type === 'session.instructions.appended') this.adjusted(event, true)
    else if (type === 'session.usage.updated') this.usage(event)
    else if (type === 'session.closed') {
      this.usage(event)
      this.finish(
        this.closing ? 'client' : event.reason === 'connection_lost' ? 'dropped' : 'provider',
      )
    } else if (type === 'error') {
      if (!this.adjusted(event, false)) this.finish('provider', providerSocketError(event))
    } else if (
      !SKIPPED.has(type) &&
      !/^(?:transport|decision|session\.output_audio\.fixture)\./u.test(type)
    ) {
      this.unknownEvents++
    }
  }

  private adjusted(event: Event, applied: boolean) {
    const id = commandOf(event)

    if (typeof id !== 'string' || !this.adjusting.delete(id)) return false
    this.emit({ type: 'adjusted', clientEventId: id, applied })

    return true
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
    if (reason === 'dropped') abandon(this.socket, CLOSE_WAIT_MS)
    else closeQuietly(this.socket)
    if (error) this.emit({ type: 'error', error })
    this.emit({ type: 'closed', reason })
  }
}

/**
 * Opens a GPT-Live session for one call: the key only in the `Authorization` header of the socket
 * to `/v1/live/sessions`, one fixed `session.start` with `store: false`, then only fixed notes.
 * Resolves once the provider confirmed the start. Its errors become our codes, never its text;
 * a failure while it opens may leave the key in doubt.
 */
export async function startOpenAILive(options: OpenAILiveOptions): Promise<Upstream> {
  const timeoutMs = options.timeoutMs ?? START_TIMEOUT_MS
  const socket: LiveSocket = await connectProviderSocket(
    options.open ?? openProviderSocket,
    openaiLiveTarget(options.key),
    timeoutMs,
    options.signal,
  )
  const ready = started(socket, timeoutMs, options.signal)

  // The socket opens while they are put together; one that fails meanwhile ends the wait.
  const instructions = await Promise.race([options.instructions, ready.then(() => '')])

  try {
    socket.send(JSON.stringify(sessionStart({ ...options, instructions })))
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
