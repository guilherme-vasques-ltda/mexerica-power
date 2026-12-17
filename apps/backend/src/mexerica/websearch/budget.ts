import { randomUUID } from 'node:crypto'

const KEPT_ENTRIES = 1000

export type WebSearchBudgetScope = {
  sessionId: string
  turnKey?: string
}

export type BudgetReservationRequest = {
  worstCaseUsd: number
  maxCallsPerTurn: number
  turnCapUsd: number
  taskCapUsd: number
}

export type BudgetReservation = {
  id: string
  worstCaseUsd: number
  settle: (actualUsd: number) => void
  release: () => void
}

export type BudgetReserveResult =
  | { ok: true; reservation: BudgetReservation }
  | { ok: false; reason: 'call_limit_exceeded' | 'budget_exceeded' }

export type WebSearchBudgetLedger = {
  reserve: (scope: WebSearchBudgetScope, request: BudgetReservationRequest) => BudgetReserveResult
  snapshot: (scope: WebSearchBudgetScope) => { turnCalls: number; turnUsd: number; taskUsd: number }
}

type CounterEntry = {
  calls: number
  usd: number
}

function touchLru(
  map: Map<string, CounterEntry>,
  key: string,
  entry: CounterEntry,
  maxEntries: number,
) {
  map.delete(key)
  map.set(key, entry)
  if (map.size > maxEntries) {
    const oldest = map.keys().next().value

    if (oldest !== undefined) map.delete(oldest)
  }
}

function scopeKeys(scope: WebSearchBudgetScope, fallbackTurnToken: string) {
  const trimmed = scope.turnKey?.trim()
  const effectiveTurn = trimmed && trimmed.length > 0 ? trimmed : fallbackTurnToken

  return {
    turnKey: `turn:${scope.sessionId}:${effectiveTurn}`,
    taskKey: `task:${scope.sessionId}`,
  }
}

/**
 * Bounded **in-memory, single-replica** budget ledger (not shared across replicas) enforcing
 * hard per-turn call limits and per-turn/per-task USD spend caps via synchronous pre-call
 * worst-case reservation and post-call settlement. When `turnKey` is absent, each reservation
 * gets an isolated per-call turn token while `taskKey` still enforces the session USD cap.
 */
export function createInMemoryWebSearchBudget(
  options: { maxEntries?: number } = {},
): WebSearchBudgetLedger {
  const maxEntries = options.maxEntries ?? KEPT_ENTRIES
  const turns = new Map<string, CounterEntry>()
  const tasks = new Map<string, CounterEntry>()

  return {
    reserve(scope, request) {
      const { turnKey, taskKey } = scopeKeys(scope, `anon:${randomUUID()}`)
      const turn = turns.get(turnKey) ?? { calls: 0, usd: 0 }
      const task = tasks.get(taskKey) ?? { calls: 0, usd: 0 }

      if (turn.calls + 1 > request.maxCallsPerTurn) {
        return { ok: false, reason: 'call_limit_exceeded' }
      }

      const worstCaseUsd = Math.max(0, request.worstCaseUsd)

      // Paid recipes must fit strictly inside both turn and task USD caps; free recipes (0 USD)
      // remain eligible even after USD budget exhaustion as long as call budget remains.
      if (
        worstCaseUsd > 0 &&
        (turn.usd + worstCaseUsd > request.turnCapUsd + 1e-9 ||
          task.usd + worstCaseUsd > request.taskCapUsd + 1e-9)
      ) {
        return { ok: false, reason: 'budget_exceeded' }
      }

      const nextTurn = { calls: turn.calls + 1, usd: turn.usd + worstCaseUsd }
      const nextTask = { calls: task.calls + 1, usd: task.usd + worstCaseUsd }

      touchLru(turns, turnKey, nextTurn, maxEntries)
      touchLru(tasks, taskKey, nextTask, maxEntries)

      let finalized = false
      const adjustUsd = (deltaUsd: number) => {
        if (deltaUsd === 0) return
        const currTurn = turns.get(turnKey)

        if (currTurn) {
          currTurn.usd = Math.max(0, currTurn.usd + deltaUsd)
        }
        const currTask = tasks.get(taskKey)

        if (currTask) {
          currTask.usd = Math.max(0, currTask.usd + deltaUsd)
        }
      }

      return {
        ok: true,
        reservation: {
          id: randomUUID(),
          worstCaseUsd,
          settle(actualUsd) {
            if (finalized) return
            finalized = true
            const clamped = Math.min(worstCaseUsd, Math.max(0, actualUsd))

            adjustUsd(clamped - worstCaseUsd)
          },
          release() {
            if (finalized) return
            finalized = true
            adjustUsd(-worstCaseUsd)
          },
        },
      }
    },

    snapshot(scope) {
      const taskKey = `task:${scope.sessionId}`
      const turn = scope.turnKey?.trim()
        ? turns.get(`turn:${scope.sessionId}:${scope.turnKey.trim()}`)
        : undefined
      const task = tasks.get(taskKey)

      return {
        turnCalls: turn?.calls ?? 0,
        turnUsd: turn?.usd ?? 0,
        taskUsd: task?.usd ?? 0,
      }
    },
  }
}

export const sharedWebSearchBudget = createInMemoryWebSearchBudget()
