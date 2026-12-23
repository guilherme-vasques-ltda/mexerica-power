import { keyInDoubt, settleKeyDoubt } from '../../provider-socket'
import { CallHistory } from '../call-history'

import type { SaidBefore } from '../call-history'
import type { Redacted } from '../redact'
import type { Upstream, UpstreamCloseReason, UpstreamEvent, UpstreamListener } from './types'
import type { AppError } from '@/lib/errors'

/** The wait before each opening in a row; once they are used up, the call ends. */
export const REOPEN_WAITS_MS = [0, 1_000, 2_000, 4_000]
/** A session that held this long starts the count again. */
export const STEADY_MS = 60_000

/** What no new session would fix: the key was refused, or its account is at a limit. */
const REFUSED = new Set(['voice_key_invalid', 'voice_provider_limited'])

export type ReopeningOptions = {
  /** Opens one session; `before` is what was said so far, only when it replaces a lost one. */
  open: (onEvent: UpstreamListener, signal: AbortSignal, before?: SaidBefore[]) => Promise<Upstream>
  /** Asks the provider over HTTP about a key a failed opening left in doubt. */
  check: () => Promise<unknown>
  onEvent: UpstreamListener
  signal: AbortSignal
  waitsMs?: readonly number[]
  now?: () => number
}

/**
 * One provider session as the call sees it, over as many as it takes: when the connection stalls
 * or closes unannounced, another session opens with the text of the call, and the call goes on.
 * Only a lost connection reopens; a session the provider ended, a refused key or a usage limit
 * ends the call, and so do too many openings in a row. No event of a lost session comes through.
 */
class ReopeningUpstream implements Upstream {
  expiresAt?: Date
  private current: Upstream | undefined
  private readonly history = new CallHistory()
  private opening = new AbortController()
  private over = false
  /** The session whose events count. */
  private session = 0
  private openedAt = 0
  private tries = 0
  private error: AppError | undefined
  /** Billed seconds of the sessions before this one, and of this one so far. */
  private before = 0
  private seconds = 0
  private readonly waits: readonly number[]
  private readonly now: () => number

  constructor(private readonly options: ReopeningOptions) {
    this.waits = options.waitsMs ?? REOPEN_WAITS_MS
    this.now = options.now ?? Date.now
  }

  async start() {
    this.current = await this.options.open(this.listener(), this.options.signal)
    this.expiresAt = this.current.expiresAt
    this.openedAt = this.now()

    return this
  }

  sendAudio(pcm: Uint8Array) {
    return this.current?.sendAudio(pcm) ?? false
  }

  endAudio() {
    this.current?.endAudio()
  }

  tell(text: Redacted, how: 'commentary' | 'thinking', delegationId: string | null) {
    return this.current?.tell?.(text, how, delegationId)
  }

  instruct(text: Redacted) {
    this.current?.instruct?.(text)
  }

  adjust(text: Redacted) {
    return this.current?.adjust?.(text)
  }

  close() {
    if (this.over) return
    this.over = true
    if (this.current) this.current.close()
    else {
      this.session++
      this.opening.abort()
      this.options.onEvent({ type: 'closed', reason: 'client' })
    }
  }

  private listener(): UpstreamListener {
    const session = ++this.session

    return (event) => {
      if (session === this.session) this.heard(event)
    }
  }

  private heard(event: UpstreamEvent) {
    if (event.type === 'error') this.error = event.error
    else if (event.type === 'closed') {
      if (this.isLoss(event.reason)) void this.reopen()
      else this.finish(event.reason, this.error)
    } else if (event.type === 'usage') {
      this.seconds = event.seconds ?? this.seconds
      this.options.onEvent({ ...event, seconds: this.before + this.seconds })
    } else {
      if (event.type === 'transcript') this.history.add(event.speaker, event.text)
      this.options.onEvent(event)
    }
  }

  private isLoss(reason: UpstreamCloseReason) {
    if (this.over) return false
    if (reason === 'dropped') return true

    return (
      reason === 'provider' &&
      this.error?.code === 'voice_provider_unreachable' &&
      !keyInDoubt(this.error)
    )
  }

  private finish(reason: UpstreamCloseReason, error?: AppError) {
    this.over = true
    this.opening.abort()
    if (error) this.options.onEvent({ type: 'error', error })
    this.options.onEvent({ type: 'closed', reason })
  }

  private async reopen() {
    this.current = undefined
    this.error = undefined
    this.session++
    this.before += this.seconds
    this.seconds = 0
    if (this.now() - this.openedAt >= STEADY_MS) this.tries = 0
    this.opening = new AbortController()
    const { signal } = this.opening

    this.options.onEvent({ type: 'reopening' })
    while (!this.over) {
      const wait = this.waits[this.tries++]

      if (wait === undefined) {
        this.finish('lost')

        return
      }
      await Bun.sleep(wait)
      const opened = await this.openAgain(signal)

      if (opened) return
    }
  }

  /** Whether there is nothing left to try: a new session is open, or the call is over. */
  private async openAgain(signal: AbortSignal) {
    if (this.over) return true
    try {
      const upstream = await this.options.open(this.listener(), signal, await this.history.latest())

      if (signal.aborted) {
        upstream.close()

        return true
      }
      this.current = upstream
      this.openedAt = this.now()
      this.options.onEvent({ type: 'resumed' })

      return true
    } catch (error) {
      if (!signal.aborted) void this.refused(error)

      return false
    }
  }

  /** Asked beside the next opening, so a slow answer never holds it back. */
  private async refused(error: unknown) {
    const settled = await settleKeyDoubt(error, this.options.check).catch(
      (cause: unknown) => cause as AppError,
    )

    if (!this.over && !this.current && REFUSED.has(settled.code)) this.finish('provider', settled)
  }
}

export const startReopening = (options: ReopeningOptions): Promise<Upstream> =>
  new ReopeningUpstream(options).start()
