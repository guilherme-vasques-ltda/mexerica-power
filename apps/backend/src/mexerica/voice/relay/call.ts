import { CallAudio } from './call-audio'
import { CLOSED, FAILURES, warning } from './ending'
import { HeldAudio } from './held-audio'
import { MessageRate, MicRate } from './limits'
import { CallPace } from './pace'
import { RELAY_AUDIO, RELAY_PROTOCOL, parseAppMessage, serverText } from './protocol'

import type { RelayCallOptions } from './call-options'
import type { CallSummary, EndReason, ServerMessage } from './protocol'
import type { Upstream, UpstreamEvent } from './upstream/types'

export type { AppSocket, CallSummary } from './protocol'
export { OUT_QUEUE_BYTES } from './call-audio'

const TICK_MS = 1_000
const PING_MS = 10_000
const PONG_MS = 20_000
const WARN_SECONDS = 60
/** A draining server tells its calls, then ends them after this long. */
const DRAIN_SECONDS = 5
/** Every this many ticks the server checks consent, the account and the sign-in again. */
const ALLOWED_TICKS = 5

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
  private openMs: number | undefined
  private muted = false
  private seq = 0
  private readonly audio = new CallAudio()
  private pingN = 0
  private pongN = 0
  private lastPong: number
  private readonly startedAt: number
  private readonly mic: MicRate
  private limitAt = Infinity
  private warned = false
  private drainAt: number | undefined
  private timer: ReturnType<typeof setInterval> | undefined
  private usageSeconds: number | undefined
  private droppedIn = 0
  private reopened = 0
  /** The microphone while a lost provider session is replaced. */
  private readonly held = new HeldAudio()
  private unknown = 0
  private reported = false
  /** How a provider's own close ends the call: a refused key, or any other failure. */
  private failure: EndReason = 'provider'
  private readonly pace: CallPace
  private readonly rate = new MessageRate()
  private ticks = 0
  private readonly now: () => number

  constructor(private readonly options: RelayCallOptions) {
    this.now = options.now ?? Date.now
    this.pace = new CallPace(options.pace, (message) => this.send(message))
    this.startedAt = this.now()
    this.lastPong = this.startedAt
    this.mic = new MicRate(this.startedAt)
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
    this.openMs = this.now() - this.startedAt
    this.send({
      type: 'ready',
      protocol: RELAY_PROTOCOL,
      audio: RELAY_AUDIO,
      limits: { maxCallSeconds: seconds, silenceSeconds: this.options.silenceSeconds },
      ...this.pace.offer(upstream),
    })
    this.send({ type: 'phase', name: 'live' })
  }

  /** One message from the app; anything outside the allowlist ends the call with `protocol`. */
  receive(data: unknown) {
    if (this.ended) return
    const message = parseAppMessage(data)

    const rate = message ? this.rate.judge(message.type, this.now()) : 'end'

    if (rate === 'drop') {
      // The app waits for an answer to each pace it asks for.
      if (message?.type === 'pace')
        this.send({ type: 'pace', value: message.value, applied: false })

      return
    }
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
    else if (message.type === 'answer') {
      if (this.options.answer) this.options.answer(message.card, message.allow)
      else this.end('protocol')
    } else if (message.type === 'pace') this.pace.ask(message.value, this.upstream, this.now())
    else if (message.type !== 'played') {
      if (!this.options.place?.(message)) this.end('protocol')
    } else {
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
    this.mic.refill(this.now())
    if (!this.live || this.muted || !this.upstream) return
    if (this.mic.take(pcm.byteLength)) this.forward(pcm)
    else this.droppedIn++
  }

  private forward(pcm: Uint8Array) {
    // Sending is what finds a stalled session out: that frame waits for the next one too.
    if (!this.held.waiting && this.upstream?.sendAudio(pcm)) {
      this.audio.evidence.inputFrames++
      this.options.watch?.sent(pcm.byteLength, pcm)
    } else this.droppedIn += this.held.waiting ? this.held.keep(pcm) : 1
  }

  /** The pace in use, for a session that replaces a lost one. */
  get paceInUse() {
    return this.pace.inUse
  }

  /** The new session gets what waited for it; the call's own clock never stopped. */
  private resumed() {
    this.reopened++
    this.pace.resumed(this.upstream)
    if (this.muted) this.upstream?.endAudio()
    for (const pcm of this.held.release()) this.forward(pcm)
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
      this.failure = FAILURES[event.error.code] ?? 'provider'
    } else if (event.type === 'closed') {
      if (!this.ended) this.end(CLOSED[event.reason] ?? this.failure)
      this.report()
    } else if (event.type === 'reopening') this.held.start()
    this.pace.upstream(event)
    this.options.watch?.upstream(event, this.seq)
    if (event.type === 'resumed') this.resumed()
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
      this.pace.tick(now)
      if (this.live && !this.held.waiting) this.options.watch?.tick?.()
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
      ...(this.reopened > 0 ? { reopened: this.reopened } : {}),
      unknown: this.unknown,
      ...(this.openMs === undefined ? {} : { openMs: this.openMs }),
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
