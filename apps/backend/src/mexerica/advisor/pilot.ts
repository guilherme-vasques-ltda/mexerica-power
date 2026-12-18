import { validCost } from './budget'
import {
  decodeAdvice,
  follows,
  isFresh,
  isPaused,
  sameCheckpoint,
  snapshot,
  triggerContext,
} from './protocol'

import type { AdviceBudget, Receipt } from './budget'
import type { Advice, Context, Observation, Seen } from './protocol'

export type { Observation } from './protocol'

export const MAX_OUTPUT_TOKENS = 500
export const TIMEOUT_MS = 8_000

type Reason = Context['reason']
type BotPolicy = Readonly<{
  team: string
  bot: string
  enabled: boolean
  executor: string
  advisor: string
  maxCost: number
  reasons: readonly Reason[]
}>

export type AdviceRequest = Readonly<{
  call: symbol
  context: Context
  signal: AbortSignal
  maxOutputTokens: typeof MAX_OUTPUT_TOKENS
}>

export type AdviceResponse = Readonly<{
  body: unknown
  outputTokens: number
  receipt?: Receipt
}>

type Adapter = Readonly<{
  model: string
  maximumCost: number | undefined
  consult(request: AdviceRequest): Promise<AdviceResponse>
}>

export type PilotOptions = Readonly<{
  channel: 'human-chat' | 'automation' | 'integration'
  team: string
  bot: string
  selectedExecutor: string
  consent: boolean
  policy?: BotPolicy
  budget?: AdviceBudget
  adapter?: Adapter
  clock: {
    now(): number
    after(ms: number, cancel: () => void): () => void
  }
  signal: AbortSignal
}>

type Stopped = 'cancelled' | 'stale' | 'timeout'
type Skip =
  | Stopped
  | 'unsafe-point'
  | 'already-consulted'
  | 'price-unavailable'
  | 'budget-limit'
  | 'reserve-failed'
  | 'invalid-response'
  | 'uncertain-cost'
  | 'unavailable'

type Outcome =
  | { kind: 'unchanged' }
  | { kind: 'skipped'; why: Skip; cost?: number }
  | { kind: 'advised'; reason: Reason; advice: Advice; cost: number }

const UNCHANGED = { kind: 'unchanged' } as const
const skipped = (why: Skip, cost?: number): Outcome =>
  cost === undefined ? { kind: 'skipped', why } : { kind: 'skipped', why, cost }

export class AdvisorTurn {
  private previous?: Seen
  private pending?: Context
  private closed?: 'cancelled' | 'stale'
  private interrupt?: (why: Stopped) => void

  constructor(private readonly options: PilotOptions) {}

  invalidate(): void {
    this.closed = 'stale'
    this.interrupt?.('stale')
  }

  async observe(event: Observation): Promise<Outcome> {
    const eligible = eligibility(this.options)

    if (!eligible) return UNCHANGED
    if (this.options.signal.aborted || this.closed === 'cancelled') return skipped('cancelled')
    if (this.closed) return skipped(this.closed)
    const checkpoint = this.checkpoint(event)

    if ('kind' in checkpoint) return checkpoint
    if (!eligible.policy.reasons.includes(checkpoint.reason)) return UNCHANGED
    if (!isPaused(event)) return skipped('unsafe-point')

    return this.reserve(eligible, checkpoint)
  }

  private checkpoint(event: Observation): Context | Outcome {
    const previous = this.previous

    if (!isFresh(event, previous)) return UNCHANGED
    const seen = snapshot(event)

    if (!seen) {
      this.invalidate()

      return skipped('stale')
    }
    this.previous = seen
    if (event.kind === 'cancelled') {
      this.closed = 'cancelled'
      this.interrupt?.('cancelled')

      return skipped('cancelled')
    }
    const contiguous = follows(previous, seen)
    const context = triggerContext(
      event,
      contiguous && seen.error !== undefined && previous?.error === seen.error,
    )

    if (
      this.pending &&
      (!contiguous || !isPaused(event) || !sameCheckpoint(this.pending, context))
    ) {
      this.invalidate()

      return skipped('stale')
    }

    return context ?? UNCHANGED
  }

  private reserve(
    { adapter, budget, policy }: Eligible,
    context: Context,
  ): Promise<Outcome> | Outcome {
    const maximum = adapter.maximumCost

    if (!validCost(maximum)) return skipped('price-unavailable')
    if (!validCost(policy.maxCost) || maximum > policy.maxCost) return skipped('budget-limit')

    let reservation

    try {
      reservation = budget.reserve({
        maximum,
        model: policy.advisor,
        reason: context.reason,
      })
    } catch {
      return skipped('reserve-failed')
    }
    if (reservation.kind !== 'reserved') return skipped(reservation.kind)

    return this.consult(adapter, budget, reservation.call, context)
  }

  private consult(adapter: Adapter, budget: AdviceBudget, call: symbol, context: Context) {
    const { clock, signal } = this.options
    const controller = new AbortController()
    const deadline = clock.now() + TIMEOUT_MS

    this.pending = context

    return new Promise<Outcome>((resolve) => {
      let settled = false
      const timer: { cancel?: () => void } = {}
      const finish = (result: Outcome) => {
        if (settled) return
        settled = true
        this.interrupt = undefined
        this.pending = undefined
        timer.cancel?.()
        signal.removeEventListener('abort', cancel)
        resolve(result)
      }
      const stop = (why: Stopped) => {
        finish(skipped(why))
        controller.abort()
      }
      const cancel = () => {
        stop('cancelled')
      }

      this.interrupt = stop
      signal.addEventListener('abort', cancel, { once: true })
      timer.cancel = clock.after(TIMEOUT_MS, () => {
        stop('timeout')
      })
      if (controller.signal.aborted) {
        timer.cancel()

        return
      }
      if (signal.aborted) {
        cancel()

        return
      }
      if (this.closed) {
        stop(this.closed)

        return
      }
      const respond = (reply: AdviceResponse) => {
        if (!settled && clock.now() >= deadline) stop('timeout')
        let cost

        try {
          cost =
            reply.receipt?.call === call && reply.receipt.role === 'advice'
              ? budget.reconcile(reply.receipt)
              : undefined
        } catch {
          cost = undefined
        }
        if (settled) return
        const advice = decodeAdvice(reply.body)

        if (cost === undefined) finish(skipped('uncertain-cost'))
        else if (
          !advice ||
          !validCost(reply.outputTokens) ||
          reply.outputTokens > MAX_OUTPUT_TOKENS
        ) {
          finish(skipped('invalid-response', cost))
        } else finish({ kind: 'advised', reason: context.reason, advice, cost })
      }

      const request = async () =>
        adapter.consult({
          call,
          context,
          signal: controller.signal,
          maxOutputTokens: MAX_OUTPUT_TOKENS,
        })

      void request()
        .then(respond)
        .catch(() => {
          finish(skipped('unavailable'))
        })
    })
  }
}

type Eligible = { policy: BotPolicy; adapter: Adapter; budget: AdviceBudget }

function eligibility(options: PilotOptions): Eligible | undefined {
  const { policy, adapter, budget, channel, team, bot, consent, selectedExecutor } = options

  if (channel !== 'human-chat' || !consent || policy?.enabled !== true || !budget) return undefined
  if (policy.team !== team || policy.bot !== bot || policy.executor !== selectedExecutor)
    return undefined
  if (!policy.advisor || policy.advisor === selectedExecutor || adapter?.model !== policy.advisor)
    return undefined

  return { policy, adapter, budget }
}
