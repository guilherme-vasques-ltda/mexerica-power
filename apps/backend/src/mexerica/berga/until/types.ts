// A delegated step that repeats until a condition the server itself can check
// is met, inside limits the request states up front (MEP-1577).
import { z } from 'zod'

import type { StoredOutcome } from '../dispatch-store'

export const UNTIL_LIMITS = {
  minAttempts: 2,
  maxAttempts: 10,
  minMinutes: 10,
  maxMinutes: 120,
  minCostUsd: 0.1,
  maxCostUsd: 100,
  // Two equal readings this far apart decide; checks a push has yet to create show up in between.
  readGapMs: 45_000,
  // Readings in a row GitHub may refuse or fail before the step stops.
  misses: 5,
  failedNames: 10,
  attemptSummary: 500,
}

const PULL_URL = /^https:\/\/github\.com\/([\w.-]+\/[\w.-]+)\/pull\/([1-9]\d{0,8})\/?$/

/** What the coordinator declares: one pull request's checks, and the three limits, all required. */
export const untilShape = z
  .object({
    pullRequest: z
      .string()
      .trim()
      .max(300)
      .regex(PULL_URL)
      .describe('https://github.com/owner/repo/pull/123. It must already exist.'),
    maxAttempts: z.number().int().min(UNTIL_LIMITS.minAttempts).max(UNTIL_LIMITS.maxAttempts),
    maxMinutes: z.number().int().min(UNTIL_LIMITS.minMinutes).max(UNTIL_LIMITS.maxMinutes),
    maxCostUsd: z.number().min(UNTIL_LIMITS.minCostUsd).max(UNTIL_LIMITS.maxCostUsd),
  })
  .strict()

export type BergaUntil = z.infer<typeof untilShape>

export function pullOf(until: Pick<BergaUntil, 'pullRequest'>) {
  const [, repository, number] = PULL_URL.exec(until.pullRequest) ?? []

  if (!repository || !number) throw new Error('Not a GitHub pull request.')

  return { repository, number: Number(number) }
}

export type CheckState = 'passed' | 'failed' | 'pending'

export type CheckReading = {
  /** Names this exact set of results on this exact commit. */
  id: string
  state: CheckState
  sha: string
  failed: string[]
}

export const UNTIL_ENDS = [
  'met',
  'attempts',
  'time',
  'cost',
  'cost_unknown',
  'unreadable',
  'cancelled',
  'gave_up',
] as const
export type UntilEnd = (typeof UNTIL_ENDS)[number]

export type StoredAttempt = {
  startedAt: Date
  /** What the Bot said when it closed the attempt; never what decides it. */
  summary?: string
  check?: Pick<CheckReading, 'state' | 'sha' | 'failed'> & { at: Date }
  costUsd?: number
}

export type StoredRepeat = {
  installationId: number
  /** `sending`: the attempt is recorded and its message may not have left yet. */
  phase: 'working' | 'verifying' | 'sending'
  /** Set when the first attempt starts. */
  deadlineAt?: Date
  attempts: StoredAttempt[]
  sentAt?: Date
  reading?: { id: string; state: CheckState; at: Date }
  /** What the Bot last reported; it becomes the step's outcome only when the checks pass. */
  outcome?: StoredOutcome
  misses?: number
  missedAt?: Date
  end?: UntilEnd
  /** The Task was asked to stop at the end and did not confirm it. */
  stopUnconfirmed?: true
}
