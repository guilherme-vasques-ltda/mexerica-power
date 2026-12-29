// MEP-1783: one job per item, without repeating. What an automation keeps of an item is its id at
// the source, its version and the job it opened, never its content. This file decides; it reads nothing.
import { createHash } from 'node:crypto'

import { z } from 'zod'

import type { QuoteAttempt } from './quote-attempt'

/** Jobs one run may open; the items left over wait for the next run. */
export const MAX_JOBS_PER_RUN = 20
/** Jobs that never started, for the same version, before the item waits for the person. */
export const MAX_TRIES = 3
export const MAX_ITEMS_PER_CHECK = 200
/** How long an opening may take before another call finishes it. */
export const OPENING_LEASE_MS = 5 * 60 * 1000
/** An item no run has seen for this long is forgotten. */
export const KEEP_MS = 180 * 24 * 60 * 60 * 1000

export const itemSchema = z
  .object({
    key: z
      .string()
      .trim()
      .min(1)
      .max(200)
      .describe(
        'The item’s own id at the source, the same on every run, e.g. github:owner/repo#123 or order:4821. Never its title, position or date, and no personal data when an id exists.',
      ),
    version: z
      .string()
      .trim()
      .min(1)
      .max(200)
      .optional()
      .describe(
        'What changes only when the item changes, e.g. its commit or its updated-at time. Leave it out when the source has none.',
      ),
  })
  .strict()

export type Item = z.infer<typeof itemSchema>

/** What a run did with an item. */
export type ItemOutcome = 'new' | 'redone' | 'already' | 'failed' | 'left'

export type TriggerItem = {
  _id: string
  triggerId: string
  /** The conversation the automation runs in. */
  sessionId: string
  userId: string
  teamId: string
  key: string
  version?: string
  /** `waiting`: a run found it and had no room left to open its job. */
  state: 'waiting' | 'opening' | 'opened' | 'failed'
  /** The latest job opened for it. */
  jobId?: string
  /** Its failed job is known to have done nothing, so a run may open another by itself. */
  unstarted?: true
  /** A run already counted that it waits for the person, so the next ones do not say it as news. */
  told?: true
  /** Numbers its jobs, so each has an id of its own and a retried opening keeps the same. */
  serial: number
  /** Jobs opened for this version. */
  tries: number
  leaseUntil?: Date
  /** The person asked for it to be handled again. */
  redo?: true
  run: { id: string; at: Date; outcome: ItemOutcome }
  handledAt?: Date
  quote?: QuoteAttempt
  seenAt: Date
  deleteAt: Date
}

export type JobReport = 'waiting' | 'ready' | 'blocked' | 'failed' | 'done'

export type ItemPlan =
  | { do: 'open'; as: 'new' | 'redone'; tries: number }
  /** A server stopped between keeping the item and starting its job. */
  | { do: 'resume' }
  /** `gaveUp`: its job failed and may have done part of the work, or none could start: the person decides. */
  | { do: 'skip'; gaveUp?: true }

/** One row per automation and item, whatever two runs do at once. */
export const itemId = (triggerId: string, key: string) =>
  createHash('sha256')
    .update(JSON.stringify([triggerId, key]))
    .digest('hex')

/** Its latest job failed, and nobody finished the work there since. */
export const jobFailed = (row: Pick<TriggerItem, 'state'>, report?: JobReport) =>
  report === 'failed' || (row.state === 'failed' && report !== 'done' && report !== 'ready')

/** How a run counts an item it opens nothing for: one that waits for the person is told once. */
export const seenAs = (plan: ItemPlan, row: TriggerItem | null): 'already' | 'failed' =>
  plan.do === 'skip' && plan.gaveUp && !row?.told ? 'failed' : 'already'

export function planItem(
  row: TriggerItem | null | undefined,
  version: string | undefined,
  report: JobReport | undefined,
  now: Date,
): ItemPlan {
  if (!row) return { do: 'open', as: 'new', tries: 0 }
  const changed = version !== undefined && row.version !== undefined && version !== row.version

  if (row.state === 'opening') {
    return row.leaseUntil && row.leaseUntil > now ? { do: 'skip' } : { do: 'resume' }
  }
  if (!row.jobId) return { do: 'open', as: 'new', tries: 0 }
  if (row.redo) return { do: 'open', as: 'redone', tries: 0 }
  if (jobFailed(row, report)) {
    // A new version does not free it either: the job that stopped partway may have made the change.
    if (!row.unstarted || report) return { do: 'skip', gaveUp: true }
    const tries = changed ? 0 : row.tries

    return tries < MAX_TRIES ? { do: 'open', as: 'redone', tries } : { do: 'skip', gaveUp: true }
  }

  return changed ? { do: 'open', as: 'redone', tries: 0 } : { do: 'skip' }
}
