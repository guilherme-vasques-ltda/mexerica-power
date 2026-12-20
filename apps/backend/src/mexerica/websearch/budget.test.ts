import { describe, expect, test } from 'bun:test'

import { createInMemoryWebSearchBudget } from './budget'

function mustReserve(
  ledger: ReturnType<typeof createInMemoryWebSearchBudget>,
  scope: { sessionId: string; turnKey?: string },
  req: { worstCaseUsd: number; maxCallsPerTurn: number; turnCapUsd: number; taskCapUsd: number },
) {
  const res = ledger.reserve(scope, req)

  if (!res.ok) throw new Error(`Expected reservation to succeed, got ${res.reason}`)

  return res.reservation
}

describe('websearch budget ledger', () => {
  test('enforces turn and task USD caps atomically under concurrent reservations', async () => {
    const ledger = createInMemoryWebSearchBudget()
    const scope = { sessionId: 'sess-1', turnKey: 'turn-1' }

    const results = await Promise.all(
      Array.from({ length: 5 }, () =>
        Promise.resolve(
          ledger.reserve(scope, {
            worstCaseUsd: 0.008,
            maxCallsPerTurn: 10,
            turnCapUsd: 0.02,
            taskCapUsd: 0.1,
          }),
        ),
      ),
    )

    const granted = results.filter((r) => r.ok)
    const denied = results.filter((r) => !r.ok)

    expect(granted).toHaveLength(2)
    expect(denied).toHaveLength(3)
    expect(denied.every((r) => r.reason === 'budget_exceeded')).toBe(true)
    expect(ledger.snapshot(scope).turnUsd).toBeCloseTo(0.016, 6)
  })

  test('settles actual lower cost and releases unused holds, while keeping free calls allowed until call cap', () => {
    const ledger = createInMemoryWebSearchBudget()
    const scope = { sessionId: 'sess-2', turnKey: 'turn-a' }

    const r1 = mustReserve(ledger, scope, {
      worstCaseUsd: 0.01,
      maxCallsPerTurn: 4,
      turnCapUsd: 0.01,
      taskCapUsd: 0.02,
    })

    r1.settle(0.006)
    expect(ledger.snapshot(scope).turnUsd).toBeCloseTo(0.006, 6)

    // Paid call exceeding remaining turn cap (0.004) fails
    const rPaidBlocked = ledger.reserve(scope, {
      worstCaseUsd: 0.005,
      maxCallsPerTurn: 4,
      turnCapUsd: 0.01,
      taskCapUsd: 0.02,
    })

    expect(rPaidBlocked).toEqual({ ok: false, reason: 'budget_exceeded' })

    // Free calls (0 USD) still succeed until maxCallsPerTurn is reached
    mustReserve(ledger, scope, {
      worstCaseUsd: 0,
      maxCallsPerTurn: 4,
      turnCapUsd: 0.01,
      taskCapUsd: 0.02,
    })

    const r2 = mustReserve(ledger, scope, {
      worstCaseUsd: 0.004,
      maxCallsPerTurn: 4,
      turnCapUsd: 0.01,
      taskCapUsd: 0.02,
    })

    r2.release()
    expect(ledger.snapshot(scope).turnUsd).toBeCloseTo(0.006, 6)

    mustReserve(ledger, scope, {
      worstCaseUsd: 0,
      maxCallsPerTurn: 4,
      turnCapUsd: 0.01,
      taskCapUsd: 0.02,
    })

    // 5th call hits maxCallsPerTurn
    const rCallCap = ledger.reserve(scope, {
      worstCaseUsd: 0,
      maxCallsPerTurn: 4,
      turnCapUsd: 0.01,
      taskCapUsd: 0.02,
    })

    expect(rCallCap).toEqual({ ok: false, reason: 'call_limit_exceeded' })
  })

  test('evicts oldest entries under LRU bound', () => {
    const ledger = createInMemoryWebSearchBudget({ maxEntries: 2 })

    ledger.reserve(
      { sessionId: 's1', turnKey: 't1' },
      { worstCaseUsd: 0.01, maxCallsPerTurn: 5, turnCapUsd: 1, taskCapUsd: 1 },
    )
    ledger.reserve(
      { sessionId: 's2', turnKey: 't2' },
      { worstCaseUsd: 0.01, maxCallsPerTurn: 5, turnCapUsd: 1, taskCapUsd: 1 },
    )
    ledger.reserve(
      { sessionId: 's3', turnKey: 't3' },
      { worstCaseUsd: 0.01, maxCallsPerTurn: 5, turnCapUsd: 1, taskCapUsd: 1 },
    )

    expect(ledger.snapshot({ sessionId: 's1', turnKey: 't1' })).toEqual({
      turnCalls: 0,
      turnUsd: 0,
      taskUsd: 0,
    })
    expect(ledger.snapshot({ sessionId: 's3', turnKey: 't3' }).turnCalls).toBe(1)
  })

  test('does not share a permanent turn bucket when turnKey is omitted while still capping session USD', () => {
    const ledger = createInMemoryWebSearchBudget()

    for (let i = 0; i < 4; i++) {
      mustReserve(
        ledger,
        { sessionId: 'no-turn' },
        { worstCaseUsd: 0, maxCallsPerTurn: 2, turnCapUsd: 0.02, taskCapUsd: 0.02 },
      )
    }

    const rPaid = mustReserve(
      ledger,
      { sessionId: 'no-turn' },
      { worstCaseUsd: 0.015, maxCallsPerTurn: 2, turnCapUsd: 0.02, taskCapUsd: 0.02 },
    )

    rPaid.settle(0.015)

    const rOverTask = ledger.reserve(
      { sessionId: 'no-turn' },
      { worstCaseUsd: 0.01, maxCallsPerTurn: 2, turnCapUsd: 0.02, taskCapUsd: 0.02 },
    )

    expect(rOverTask).toEqual({ ok: false, reason: 'budget_exceeded' })
  })
})
