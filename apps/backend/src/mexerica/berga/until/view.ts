// What the Tower and the coordinator read of a repeating step.
import { UNTIL_LIMITS } from './types'

import type { StoredStep } from '../dispatch-store'
import type { CheckState, UntilEnd } from './types'

export type BergaUntilView = {
  pullRequest: string
  maxAttempts: number
  maxMinutes: number
  maxCostUsd: number
  /** How many attempts started. */
  attempt: number
  phase?: 'working' | 'verifying'
  deadlineAt?: string
  costUsd?: number
  end?: UntilEnd
  stopUnconfirmed?: true
  attempts?: {
    startedAt: string
    summary?: string
    costUsd?: number
    check?: { state: CheckState; sha: string; failed: string[]; at: string }
  }[]
}

const cents = (usd: number) => Math.round(usd * 100) / 100

const LIVE = new Set(['starting', 'running', 'waiting'])

export function untilView(
  { until, repeat, status }: Pick<StoredStep, 'until' | 'repeat' | 'status'>,
  audience: 'person' | 'model',
): { until?: BergaUntilView } {
  if (!until || !repeat) return {}
  const costs = repeat.attempts.flatMap(({ costUsd }) => (costUsd === undefined ? [] : [costUsd]))
  const attempts = repeat.attempts.map(({ startedAt, summary, costUsd, check }) => ({
    startedAt: startedAt.toISOString(),
    ...(summary ? { summary: summary.slice(0, UNTIL_LIMITS.attemptSummary) } : {}),
    ...(costUsd === undefined ? {} : { costUsd: cents(costUsd) }),
    ...(check
      ? {
          check: {
            state: check.state,
            sha: check.sha,
            failed: check.failed,
            at: check.at.toISOString(),
          },
        }
      : {}),
  }))

  return {
    until: {
      ...until,
      attempt: repeat.attempts.length,
      ...(LIVE.has(status) && repeat.attempts.length
        ? { phase: repeat.phase === 'verifying' ? ('verifying' as const) : ('working' as const) }
        : {}),
      ...(repeat.deadlineAt ? { deadlineAt: repeat.deadlineAt.toISOString() } : {}),
      ...(costs.length ? { costUsd: cents(costs.reduce((sum, cost) => sum + cost, 0)) } : {}),
      ...(repeat.end ? { end: repeat.end } : {}),
      ...(repeat.stopUnconfirmed ? { stopUnconfirmed: true as const } : {}),
      ...(audience === 'person' ? { attempts } : {}),
    },
  }
}
