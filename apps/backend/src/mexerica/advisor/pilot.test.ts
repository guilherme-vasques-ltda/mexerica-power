import { describe, expect, test } from 'bun:test'

import { TurnBudget } from './budget'
import { AdvisorTurn, MAX_OUTPUT_TOKENS, TIMEOUT_MS } from './pilot'

import type { AdviceRequest, AdviceResponse, Observation, PilotOptions } from './pilot'

function clock() {
  let time = 0
  const timers = new Map<() => void, number>()

  return {
    now: () => time,
    after(ms: number, action: () => void) {
      timers.set(action, time + ms)

      return () => timers.delete(action)
    },
    advance(ms: number, runTimers = true) {
      time += ms
      if (runTimers) {
        for (const [action, due] of timers) if (due <= time) action()
      }
    },
  }
}

const advice = {
  steps: ['check-preconditions', 'try-alternative'],
  risk: 'unverified-input',
  stop: 'validation-failed',
}
const policy = {
  enabled: true,
  team: 'team-a',
  bot: 'bot-a',
  executor: 'executor',
  advisor: 'strong',
  maxCost: 40,
  reasons: ['repeated-error', 'classified-risk'],
} as const
const failure = (
  sequence: number,
  change?: Partial<Extract<Observation, { kind: 'failure' }>>,
): Observation => ({
  sequence,
  step: 1,
  phase: 'execute',
  pause: 'safe',
  kind: 'failure',
  error: 'check-failed',
  ...change,
})
const risk: Observation = {
  sequence: 1,
  step: 1,
  phase: 'plan',
  kind: 'before-action',
  pause: 'safe',
  risk: 'unverified-effect',
}

function setup(change: Partial<PilotOptions> = {}) {
  const scheduler = clock()
  const budget = new TurnBudget({ ceiling: 100, executorFloor: 60 })
  let markAccounted!: () => void
  const accounted = new Promise<void>((done) => {
    markAccounted = done
  })
  const cancel = new AbortController()
  const requests: AdviceRequest[] = []
  let resolve!: (result: AdviceResponse) => void
  const pending = new Promise<AdviceResponse>((done) => {
    resolve = done
  })
  const options: PilotOptions = {
    channel: 'human-chat',
    team: 'team-a',
    bot: 'bot-a',
    selectedExecutor: 'executor',
    consent: true,
    policy,
    clock: scheduler,
    signal: cancel.signal,
    budget: {
      reserve: (quote) => budget.reserve(quote),
      reconcile(receipt) {
        const amount = budget.reconcile(receipt)

        markAccounted()

        return amount
      },
    },
    adapter: {
      model: policy.advisor,
      maximumCost: 30,
      consult(request) {
        requests.push(request)

        return pending
      },
    },
    ...change,
  }

  return {
    turn: new AdvisorTurn(options),
    options,
    scheduler,
    requests,
    resolve,
    budget,
    cancel,
    accounted,
  }
}

function reply(request: AdviceRequest, body: unknown = advice): AdviceResponse {
  return {
    body,
    receipt: { call: request.call, role: 'advice', cost: 12, source: 'separate' },
    outputTokens: 20,
  }
}

describe('advisor pilot', () => {
  test('clients with no capability and Bots without opt-in leave the selected executor unchanged', async () => {
    for (const options of [
      { policy: undefined },
      { adapter: undefined },
      { channel: 'automation' },
      { channel: 'integration' },
      { bot: 'other-bot' },
      { team: 'other-team' },
      { consent: false },
      { selectedExecutor: 'manual-choice' },
      { policy: { ...policy, enabled: false } },
      { policy: { ...policy, reasons: ['repeated-error'] } },
      { policy: { ...policy, advisor: policy.executor } },
      { policy: { ...policy, advisor: 'not-certified' } },
      { budget: undefined },
    ] satisfies Partial<PilotOptions>[]) {
      const { turn, requests } = setup(options)

      expect((await turn.observe(risk)).kind).not.toBe('advised')
      expect(requests).toHaveLength(0)
    }
  })

  test('counts only consecutive equivalent events in the same phase, without a gap or progress', async () => {
    const { turn, requests, resolve } = setup()

    await turn.observe(failure(1))
    await turn.observe(failure(1))
    await turn.observe(failure(3))
    await turn.observe(failure(4, { phase: 'verify' }))
    await turn.observe({ sequence: 5, step: 1, phase: 'verify', kind: 'progress' })
    await turn.observe(failure(6, { phase: 'verify' }))
    await turn.observe(failure(7, { phase: 'verify', error: 'missing-input' }))
    await turn.observe(failure(8, { step: 2, phase: 'verify', error: 'missing-input' }))
    expect(requests).toHaveLength(0)
    const result = turn.observe(failure(9, { step: 2, phase: 'verify', error: 'missing-input' }))

    expect(requests[0]).toMatchObject({
      context: { reason: 'repeated-error', phase: 'verify', error: 'missing-input' },
      maxOutputTokens: MAX_OUTPUT_TOKENS,
    })
    resolve(reply(requests[0]!))
    expect(await result).toMatchObject({ kind: 'advised', advice, cost: 12 })
  })

  test('approval wait, refusal and cancellation do not count, and no safe pause means no call', async () => {
    for (const kind of ['approval-wait', 'denied', 'cancelled'] as const) {
      const { turn, requests } = setup()

      await turn.observe(failure(1))
      await turn.observe({ sequence: 2, step: 1, phase: 'execute', kind })
      await turn.observe(failure(3))
      expect(requests).toHaveLength(0)
    }
    const { turn, requests } = setup()

    expect(await turn.observe({ ...risk, pause: 'unsupported' })).toMatchObject({
      kind: 'skipped',
      why: 'unsafe-point',
    })
    expect(requests).toHaveLength(0)
  })

  test('projects only classified data and locks competing checkpoints before a request', async () => {
    const { turn, requests, resolve, budget } = setup()
    const eventWithExtraData = { ...risk, history: ['not for the adapter'], arbitrary: 'ignored' }
    const result = turn.observe(eventWithExtraData)

    expect(await turn.observe({ ...risk, sequence: 2 })).toMatchObject({
      kind: 'skipped',
      why: 'already-consulted',
    })
    const request = requests[0]!

    expect(requests).toHaveLength(1)
    expect(request.context).toEqual({
      reason: 'classified-risk',
      phase: 'plan',
      risk: 'unverified-effect',
    })
    expect(Object.keys(request).sort((a, b) => a.localeCompare(b))).toEqual([
      'call',
      'context',
      'maxOutputTokens',
      'signal',
    ])
    expect(budget.snapshot()).toMatchObject({ reserved: 30, spent: 0, executorFloor: 60 })
    resolve(reply(request))
    expect(await result).toMatchObject({ kind: 'advised', reason: 'classified-risk' })
    expect(await turn.observe({ ...risk, sequence: 3 })).toMatchObject({
      kind: 'skipped',
      why: 'already-consulted',
    })
    expect(budget.snapshot()).toMatchObject({ reserved: 0, spent: 12 })
  })

  test('uncertain or missing price, ceiling and reserve failure skip with no dispatch', async () => {
    const { options } = setup()

    for (const [change, why] of [
      [{ adapter: { ...options.adapter!, maximumCost: undefined } }, 'price-unavailable'],
      [{ adapter: { ...options.adapter!, maximumCost: Number.NaN } }, 'price-unavailable'],
      [{ budget: new TurnBudget({ ceiling: 85, executorFloor: 60 }) }, 'budget-limit'],
      [{ policy: { ...policy, maxCost: 25 } }, 'budget-limit'],
      [
        {
          budget: {
            reserve() {
              throw new Error('unavailable')
            },
            reconcile() {
              throw new Error('cannot reconcile without a reservation')
            },
          },
        },
        'reserve-failed',
      ],
    ] satisfies [Partial<PilotOptions>, string][]) {
      const { turn } = setup(change)

      expect(await turn.observe(risk)).toMatchObject({ kind: 'skipped', why })
    }
  })

  test('another observer cannot reserve on the same turn budget', async () => {
    const { turn, options, requests, resolve } = setup()
    const duplicate = new AdvisorTurn(options)
    const result = turn.observe(risk)

    expect(await duplicate.observe(risk)).toMatchObject({
      kind: 'skipped',
      why: 'already-consulted',
    })
    expect(requests).toHaveLength(1)
    resolve(reply(requests[0]!))
    await result
  })

  test('an invalid or overlong response is discarded but an authoritative receipt still counts', async () => {
    for (const variant of [
      { body: { ...advice, grant: true } },
      { body: { ...advice, steps: ['perform-action'] } },
      { body: { ...advice, steps: [] } },
      { outputTokens: 501 },
    ]) {
      const { turn, requests, budget, resolve } = setup()
      const result = turn.observe(risk)

      resolve({ ...reply(requests[0]!), ...variant })
      expect(await result).toMatchObject({ kind: 'skipped', why: 'invalid-response', cost: 12 })
      expect(budget.snapshot()).toMatchObject({ reserved: 0, spent: 12 })
    }
  })

  test('timeout including an overdue timer discards advice; a late receipt can settle, never resume', async () => {
    for (const runTimer of [true, false]) {
      const { turn, scheduler, requests, budget, resolve, accounted } = setup()
      const result = turn.observe(risk)

      scheduler.advance(TIMEOUT_MS - 1)
      expect(requests[0]!.signal.aborted).toBe(false)
      scheduler.advance(1, runTimer)
      if (runTimer) {
        expect(await result).toMatchObject({ kind: 'skipped', why: 'timeout' })
        expect(budget.snapshot()).toMatchObject({ reserved: 30, spent: 0 })
      }
      resolve(reply(requests[0]!))
      expect(await result).toMatchObject({ kind: 'skipped', why: 'timeout' })
      await accounted
      expect(requests[0]!.signal.aborted).toBe(true)
      expect(budget.snapshot()).toMatchObject({ reserved: 0, spent: 12 })
    }
  })

  test('cancellation and invalidation stop pending advice, including policy changes and progress', async () => {
    for (const how of ['cancel', 'invalidate', 'progress'] as const) {
      const { turn, requests, cancel, budget, resolve, accounted } = setup()
      const result = turn.observe(risk)

      if (how === 'cancel') cancel.abort()
      if (how === 'invalidate') turn.invalidate()
      if (how === 'progress') {
        await turn.observe({ sequence: 2, step: 1, phase: 'plan', kind: 'progress' })
      }
      expect(await result).toMatchObject({
        kind: 'skipped',
        why: how === 'cancel' ? 'cancelled' : 'stale',
      })
      expect(requests[0]!.signal.aborted).toBe(true)
      expect(budget.snapshot().reserved).toBe(30)
      resolve(reply(requests[0]!))
      await accounted
      expect(budget.snapshot().spent).toBe(12)
    }
    const { turn, requests, cancel } = setup()

    cancel.abort()
    expect(await turn.observe(risk)).toMatchObject({ kind: 'skipped', why: 'cancelled' })
    expect(requests).toHaveLength(0)
  })

  test('unavailable transport or uncertain receipt keep reserve and do not deliver advice', async () => {
    const noAdapter = setup({
      adapter: {
        model: policy.advisor,
        maximumCost: 30,
        consult: () => Promise.reject(new Error('unknown spend')),
      },
    })

    expect(await noAdapter.turn.observe(risk)).toMatchObject({
      kind: 'skipped',
      why: 'unavailable',
    })
    expect(noAdapter.budget.snapshot()).toMatchObject({ reserved: 30, spent: 0 })
    for (const invalid of ['missing', 'different-call', 'over-reserve'] as const) {
      const { turn, requests, budget, resolve } = setup()
      const result = turn.observe(risk)
      const message = reply(requests[0]!)
      const receipt =
        invalid === 'missing'
          ? undefined
          : {
              ...message.receipt!,
              call: invalid === 'different-call' ? Symbol('other-turn') : requests[0]!.call,
              cost: 31,
            }

      resolve({ ...message, receipt })
      expect(await result).toMatchObject({ kind: 'skipped', why: 'uncertain-cost' })
      expect(budget.snapshot()).toMatchObject({ reserved: 30, spent: 0 })
    }
  })

  test('reconciliation is idempotent by call and role and does not re-add included quota', () => {
    const budget = new TurnBudget({ ceiling: 100, executorFloor: 60 })
    const claim = budget.reserve({ maximum: 30, model: 'strong', reason: 'classified-risk' })

    expect(claim.kind).toBe('reserved')
    if (claim.kind !== 'reserved') throw new Error('expected reserve')
    const receipt = {
      call: claim.call,
      role: 'advice',
      cost: 12,
      source: 'executor-quota',
    } as const

    expect(budget.reconcile({ ...receipt, call: Symbol('other-turn') })).toBeUndefined()
    expect(budget.reconcile({ ...receipt, role: 'execution' })).toBeUndefined()
    expect(budget.reconcile(receipt)).toBe(12)
    expect(budget.reconcile({ ...receipt, cost: 4, source: 'separate' })).toBeUndefined()
    expect(budget.snapshot()).toMatchObject({ reserved: 0, spent: 12, separateUsage: 0 })
  })
})
