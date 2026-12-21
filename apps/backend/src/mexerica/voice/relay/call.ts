import { CallAudio } from './call-audio'
import { warning } from './ending'
import { MessageRate } from './limits'
import { RELAY_AUDIO, RELAY_PROTOCOL, RELAY_RATE, parseAppMessage, serverText } from './protocol'

import type { AppSocket, CallSummary, EndReason, ServerMessage } from './protocol'
import type { CallWatch, Upstream, UpstreamEvent, UpstreamListener } from './upstream/types'

export type { AppSocket, CallSummary } from './protocol'
export { OUT_QUEUE_BYTES } from './call-audio'

const BYTES_PER_SECOND = RELAY_RATE * 2
/** An app may send up to 1.5x real time; the excess is dropped, with 1 s of slack. */
const IN_RATE = BYTES_PER_SECOND * 1.5
/** Audio frames an app may send a second: 1.5x real time in 20 ms frames, the smallest in use. */
const IN_FRAMES = 75

const TICK_MS = 1_000
const PING_MS = 10_000
const PONG_MS = 20_000
const WARN_SECONDS = 60
/** A draining server tells its calls, then ends them after this long. */
const DRAIN_SECONDS = 5
/** Every this many ticks the server checks consent, the account and the sign-in again. */
const ALLOWED_TICKS = 5

export type RelayCallOptions = {
  socket: AppSocket
  maxCallSeconds: number
  /** Silence before the call ends, told to the app in \`ready\`. */
  silenceSeconds?: number
  /** Opens the provider session; its events come to `onEvent`. */
  connect: (onEvent: UpstreamListener, signal: AbortSignal) => Promise<Upstream>
  /** How a failure to open ends the call: `key`, `busy` or `provider`. */
  failed: (error: unknown) => Promise<EndReason>
  /** Once, when the call is over on both sides. */
  onEnd: (summary: CallSummary, audio: CallAudio['evidence']) => void
  shuttingDown: () => boolean
  /** Whether consent, the account and the sign-in still hold; false or a failure ends the call. */
  allowed?: () => Promise<boolean>
  watch?: CallWatch
  now?: () => number
}

/**
 * One live call between an app and a provider. The app's messages go through the allowlist and
 * only its audio reaches the provider, as a message the adapter builds; the provider's audio goes
 * to the app numbered. The server ends the call on its own clock: time limit, a draining server,
 * an app that stopped answering or that cannot keep up, whatever the app does.
 */
export class RelayCall {
  private upstream: Upstream | undefined
  /** Set while the provider session opens; aborting it cancels the opening. */
  private opening: AbortController | undefined
  private ended: EndReason | undefined
  private live = false
  private muted = false
  private seq = 0
  private readonly audio = new CallAudio()
  private pingN = 0
  private pongN = 0
  private lastPong: number
  private readonly startedAt: number
  private tokens = IN_RATE
  private frames = IN_FRAMES
  private refilled: number
  private limitAt = Infinity
  private warned = false
  private drainAt: number | undefined
  private timer: ReturnType<typeof setInterval> | undefined
  private usageSeconds: number | undefined
  private droppedIn = 0
  private unknown = 0
  private reported = false
  /** How a provider's own close ends the call: a refused key, or any other failure. */
  private failure: EndReason = 'provider'
  private readonly rate = new MessageRate()
  private ticks = 0
  private readonly now: () => number

  constructor(private readonly options: RelayCallOptions) {
    this.now = options.now ?? Date.now
    this.startedAt = this.now()
    this.lastPong = this.startedAt
    this.refilled = this.startedAt
  }

  /** The app is connected: the provider session opens, and the microphone only flows after it. */
  async open() {
    this.send({ type: 'phase', name: 'connecting' })
    this.timer = setInterval(this.tick.bind(this), TICK_MS)
    let upstream: Upstream

    this.opening = new AbortController()
    try {
      upstream = await this.options.connect(this.onUpstream.bind(this), this.opening.signal)
    } catch (error) {
      this.opening = undefined
      if (this.ended) this.report()
      else this.end(await this.options.failed(error).catch(() => 'provider' as const))

      return
    }
    this.opening = undefined
    this.upstream = upstream
    if (this.ended) {
      upstream.close()

      return
    }
    const expires = upstream.expiresAt
      ? (upstream.expiresAt.getTime() - this.now()) / 1000 - 60
      : Infinity
    const seconds = Math.max(0, Math.floor(Math.min(this.options.maxCallSeconds, expires)))

    this.limitAt = this.now() + seconds * 1000
    this.live = true
    this.send({
      type: 'ready',
      protocol: RELAY_PROTOCOL,
      audio: RELAY_AUDIO,
      limits: { maxCallSeconds: seconds, silenceSeconds: this.options.silenceSeconds },
    })
    this.send({ type: 'phase', name: 'live' })
  }

  /** One message from the app; anything outside the allowlist ends the call with `protocol`. */
  receive(data: unknown) {
    if (this.ended) return
    const message = parseAppMessage(data)

    const rate = message ? this.rate.judge(message.type, this.now()) : 'end'

    if (rate === 'drop') return
    if (!message || rate === 'end') {
      this.end('protocol')

      return
    }
    if (message.type === 'audio') this.audioIn(message.pcm)
    else if (message.type === 'mute') {
      this.muted = message.on
      if (message.on) this.upstream?.endAudio()
    } else if (message.type === 'pong') {
      if (message.n !== this.pingN || this.pongN === this.pingN) {
        this.end('protocol')

        return
      }
      this.pongN = message.n
      this.lastPong = this.now()
    } else if (message.type === 'hangup') this.end('hangup')
    else {
      this.audio.played(message.seq)
      this.options.watch?.played(message.seq)
    }
  }

  /** The app's socket closed or failed without hanging up. */
  appGone() {
    this.end('dropped', false)
  }

  end(reason: EndReason, tellApp = true) {
    if (this.ended) return
    this.ended = reason
    clearInterval(this.timer)
    if (tellApp) this.send({ type: 'ended', reason })
    this.attempt(() => this.options.socket.close(1000, reason))
    if (this.upstream) this.upstream.close()
    else if (this.opening) this.opening.abort()
    else this.report()
  }

  private audioIn(pcm: Uint8Array) {
    const now = this.now()
    const seconds = (now - this.refilled) / 1000

    this.tokens = Math.min(IN_RATE, this.tokens + seconds * IN_RATE)
    this.frames = Math.min(IN_FRAMES, this.frames + seconds * IN_FRAMES)
    this.refilled = now
    if (!this.live || this.muted || !this.upstream) return
    if (this.tokens < pcm.byteLength || this.frames < 1) {
      this.droppedIn++

      return
    }
    this.tokens -= pcm.byteLength
    this.frames -= 1
    if (this.upstream.sendAudio(pcm)) {
      this.audio.evidence.inputFrames++
      this.options.watch?.sent(pcm.byteLength, pcm)
    } else this.droppedIn++
  }

  private onUpstream(event: UpstreamEvent) {
    if (this.live && !this.ended) this.audio.observed(event)
    if (event.type === 'audio') this.audioOut(event.pcm)
    else if (event.type === 'interrupted') this.send({ type: 'flush', seq: this.seq })
    else if (event.type === 'going')
      this.send({ type: 'ending', reason: 'connection', inSeconds: event.inSeconds })
    else if (event.type === 'usage') {
      if (event.seconds !== undefined) this.usageSeconds = event.seconds
    } else if (event.type === 'error') {
      this.failure = event.error.code === 'voice_provider_limited' ? 'busy' : 'provider'
    } else if (event.type === 'closed') {
      const closed =
        event.reason === 'dropped' || event.reason === 'expired'
          ? ({ dropped: 'dropped', expired: 'connection' } as const)[event.reason]
          : this.failure

      if (!this.ended) this.end(event.reason === 'client' ? 'provider' : closed)
      this.report()
    }
    this.options.watch?.upstream(event, this.seq)
  }

  private audioOut(pcm: Uint8Array) {
    if (this.ended || !this.live) return
    if (!this.audio.fits(this.options.socket.bufferedAmount() + pcm.byteLength, this.now)) return
    this.seq++
    this.send({ type: 'audio', seq: this.seq })
    if (this.raw(pcm)) this.audio.sent(this.seq)
  }

  /** The server's clock, every second: drain, time limit, an app that stopped answering. */
  tick() {
    if (this.ended) return
    const now = this.now()

    if (this.options.allowed && ++this.ticks % ALLOWED_TICKS === 0) {
      void this.options.allowed().then(
        (allowed) => allowed || this.end('consent'),
        () => this.end('consent'),
      )
    }
    if (this.drainAt === undefined && this.options.shuttingDown()) {
      this.drainAt = now + DRAIN_SECONDS * 1000
      this.send({ type: 'ending', reason: 'server', inSeconds: DRAIN_SECONDS })
    }
    if (this.drainAt !== undefined && now >= this.drainAt) this.end('server')
    else if (this.live && now >= this.limitAt) this.end('limit')
    else if (this.audio.stuck(now)) this.end('dropped')
    else if (now - this.lastPong > PONG_MS) this.end('dropped')
    else {
      if (this.live && !this.warned && now >= this.limitAt - WARN_SECONDS * 1000) {
        this.warned = true
        this.send({
          type: 'ending',
          reason: 'limit',
          inSeconds: Math.max(0, Math.round((this.limitAt - now) / 1000)),
        })
      }
      if (this.live) this.options.watch?.tick?.()
      if (now - this.startedAt >= (this.pingN + 1) * PING_MS) {
        this.pingN++
        this.send({ type: 'ping', n: this.pingN })
      }
    }
  }

  private report() {
    if (this.reported || !this.ended) return
    this.reported = true
    const summary: CallSummary = {
      reason: this.ended,
      seconds: Math.round((this.now() - this.startedAt) / 1000),
      ...(this.usageSeconds === undefined ? {} : { usageSeconds: this.usageSeconds }),
      droppedIn: this.droppedIn,
      droppedOut: this.audio.droppedOut,
      unknown: this.unknown,
    }

    this.options.onEnd(summary, this.audio.evidence)
  }

  /** One message to the app, from the allowlist the server speaks. */
  send(message: ServerMessage) {
    if (this.ended && message.type !== 'ended') return
    this.raw(serverText(message))
    const said = message.type === 'ending' && warning(message.reason, message.inSeconds)

    if (said) this.upstream?.instruct?.(said)
  }

  private raw(data: string | Uint8Array) {
    return this.attempt(() => this.options.socket.send(data))
  }

  /** The app may be gone already; its close ends the call. */
  private attempt<T>(run: () => T) {
    try {
      return run()
    } catch {
      // already closed
    }
  }
}
