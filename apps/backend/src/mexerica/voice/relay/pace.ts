import { livePaceText } from '../voice-tuning'

import { fixedText } from './redact'

import type { Pace } from '../voice-tuning'
import type { ServerMessage } from './protocol'
import type { Upstream, UpstreamEvent } from './upstream/types'

/** A provider that has not confirmed a pace by now is told to the app as not applied. */
export const PACE_WAIT_MS = 10_000

type Asked = { id: string; pace: Pace; at: number; late?: true }

/**
 * The speaking pace of one call, changed while it is open. The app picks one of three values and the
 * server writes the instruction; the app is told it applied only once the provider confirmed it.
 */
export class CallPace {
  private asked: Asked | undefined

  constructor(
    /** What the call was opened with; absent when its provider takes no pace. */
    private current: Pace | undefined,
    private readonly send: (message: ServerMessage) => void,
  ) {}

  /** What `ready` tells the app: the pace in use, only when this session can change it. */
  offer(upstream: Upstream): { pace?: Pace } {
    return this.current && upstream.adjust ? { pace: this.current } : {}
  }

  /** What a session that replaces a lost one starts with. */
  get inUse() {
    return this.current
  }

  /** A new session took over: a pace still waiting for its answer is asked of it. */
  resumed(upstream: Upstream | undefined) {
    if (this.asked && !this.asked.late) this.ask(this.asked.pace, upstream, this.asked.at)
    else this.asked = undefined
  }

  ask(pace: Pace, upstream: Upstream | undefined, now: number) {
    const id = this.current && upstream?.adjust?.(fixedText(livePaceText(pace)))

    this.asked = id ? { id, pace, at: now } : undefined
    if (!id) this.answer(pace, false)
  }

  upstream(event: UpstreamEvent) {
    if (event.type !== 'adjusted' || event.clientEventId !== this.asked?.id) return
    const { pace, late } = this.asked

    this.asked = undefined
    if (event.applied) this.current = pace
    if (event.applied || !late) this.answer(pace, event.applied)
  }

  /** Every second: a confirmation that never came frees the app; one that comes later still counts. */
  tick(now: number) {
    if (!this.asked || this.asked.late || now - this.asked.at < PACE_WAIT_MS) return
    this.asked.late = true
    this.answer(this.asked.pace, false)
  }

  private answer(value: Pace, applied: boolean) {
    this.send({ type: 'pace', value, applied })
  }
}
