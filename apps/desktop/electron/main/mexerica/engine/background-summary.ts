import {
  maxSummaryApply,
  PREPARE_MIN,
  validSummaryLimits,
} from '../../../../shared/mexerica/openai-background-summary.ts'

import { prepareOpenAiSummary } from './background-summary-request.ts'

import type {
  SummaryLimits,
  SummaryOffer,
} from '../../../../shared/mexerica/openai-background-summary.ts'
import type { PreparedSummary, SummarySource } from './background-summary-request.ts'

export type SummaryReading = {
  used: number
  nativeAt: number
  nativeCompacted: boolean
  usedPrepared: boolean
  source?: SummarySource
}
type Ready = { prepared: PreparedSummary; expires: number }
type SummaryTurn = {
  prepareSummary?: number
  prepared?: PreparedSummary
  finish: (reading?: SummaryReading) => void
}
type State = {
  scope: string
  used: number
  maxApplyAt: number
  attempted: boolean
  failed: boolean
  running?: AbortController
  ready?: Ready
  applied?: PreparedSummary
}

const DEADLINE = 60_000
const FRESHNESS = 10 * 60_000

export class BackgroundSummaries {
  private states = new Map<string, State>()
  private readonly prepare: typeof prepareOpenAiSummary
  private readonly now: () => number

  constructor(prepare = prepareOpenAiSummary, now = Date.now) {
    this.prepare = prepare
    this.now = now
  }

  cancel(id: string, keepLimit = false) {
    const entry = this.states.get(id)

    entry?.running?.abort()
    this.states.delete(id)
    if (entry && keepLimit) {
      const next = this.state(id, entry.scope)

      next.maxApplyAt = entry.maxApplyAt
      next.attempted = entry.attempted
    }
  }

  clear() {
    for (const id of this.states.keys()) this.cancel(id)
  }

  private state(id: string, scope: string) {
    const existing = this.states.get(id)

    if (existing?.scope === scope) return existing
    this.cancel(id)
    const entry: State = { scope, used: 0, maxApplyAt: 0, attempted: false, failed: false }

    this.states.set(id, entry)

    return entry
  }

  offer(id: string, scope: string, limits: SummaryLimits | null): SummaryOffer | null {
    const state = this.states.get(id)

    if (state?.scope !== scope || state.maxApplyAt <= PREPARE_MIN) return null
    const configured = validSummaryLimits(limits, state.maxApplyAt) ? limits : null

    return {
      maxApplyAt: state.maxApplyAt,
      limits: configured,
      phase: !configured
        ? 'off'
        : state.running
          ? 'preparing'
          : state.ready && state.ready.expires > this.now()
            ? 'ready'
            : state.applied
              ? 'applied'
              : state.failed || state.ready
                ? 'failed'
                : 'waiting',
    }
  }

  turn(
    id: string,
    scope: string,
    limits: SummaryLimits | null,
    model: string,
    key: () => Promise<string | null>,
    account: AbortSignal,
    claim: (digest: string) => boolean = () => true,
  ): SummaryTurn {
    const state = this.state(id, scope)
    const enabled = validSummaryLimits(limits, state.maxApplyAt)

    if (!enabled && (state.running || state.ready || state.applied)) {
      this.cancel(id, true)

      return this.turn(id, scope, null, model, key, account, claim)
    }
    if (state.ready && state.ready.expires <= this.now()) {
      state.ready = undefined
      state.failed = true
    }
    const proposed = enabled && state.used >= limits.applyAt ? state.ready : undefined
    const prepared = proposed?.prepared ?? (enabled ? state.applied : undefined)

    if (proposed) state.ready = undefined

    return {
      prepareSummary: enabled ? limits.prepareAt : undefined,
      prepared,
      finish: (reading?: SummaryReading) => {
        if (this.states.get(id) !== state || account.aborted || !reading) return
        state.used = reading.used
        state.maxApplyAt = maxSummaryApply(reading.nativeAt)
        if (prepared) state.applied = reading.usedPrepared ? prepared : undefined
        if (!enabled || !validSummaryLimits(limits, state.maxApplyAt)) return
        if (reading.nativeCompacted || reading.used >= reading.nativeAt) {
          state.running?.abort()
          state.ready = undefined
          state.applied = undefined
        }
        if (reading.used < limits.prepareAt) {
          state.attempted = false
          state.failed = false

          return
        }
        if (
          state.running ||
          state.attempted ||
          state.ready ||
          reading.nativeCompacted ||
          reading.used > state.maxApplyAt ||
          !reading.source
        )
          return
        const controller = new AbortController()
        const signal = AbortSignal.any([account, controller.signal, AbortSignal.timeout(DEADLINE)])

        state.attempted = true
        state.running = controller
        const source = reading.source

        void new Promise<void>((resolve) => setImmediate(resolve))
          .then(() => {
            signal.throwIfAborted()

            if (claim(source.digest)) return this.prepare(source, model, key, signal)
          })
          .then((result) => {
            if (signal.aborted) return
            if (result) state.ready = { prepared: result, expires: this.now() + FRESHNESS }
            else state.failed = true
          })
          .catch(() => {
            state.failed = !controller.signal.aborted && !account.aborted
          })
          .finally(() => {
            if (state.running === controller) state.running = undefined
          })
      },
    }
  }
}
