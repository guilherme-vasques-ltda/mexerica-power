// Knowing when nothing was being received. While this server runs and an account can be read, a
// sign of life is written for it every few seconds. A longer silence, a lost authorization or a
// delivery that failed here is an interval to recover, with its cursors. Ids and times only.
import { ObjectId } from 'mongodb'

import { db } from '@/lib/db'

import { inboxAccounts } from '../store'

import type { Owner } from '../store'
import type { Collection } from 'mongodb'

export const BEAT_MS = 15_000
/** Slack delivers again for some minutes; a silence shorter than this loses nothing. */
export const SILENCE_MS = 90_000

export type Interval = { from: Date; to: Date }

/** One channel's history, or one followed thread when it has a `threadTs`. */
export type SweepTarget = {
  channelId: string
  threadTs: string
  /** What is left to read, as Slack timestamps. */
  oldest: string
  latest: string
  pages: number
  done: boolean
  failures?: number
}

export type SweepPlan = Interval & {
  /** The whole interval the person is told about. */
  noticeFrom: Date
  noticeTo: Date
  /** Part of it could not be read: older than the window, or past the page cap. */
  truncated: boolean
  targets: SweepTarget[]
}

export type RecoveryRow = Owner & {
  accountId: string
  aliveAt: Date
  /** The authorization was lost: what follows the last sign of life was not received. */
  broken: boolean
  /** Intervals not planned yet. */
  gaps: Interval[]
  plan?: SweepPlan
  /** When each method may be asked again, kept so a restart does not forget a Retry-After. */
  nextHistoryAt?: Date
  nextRepliesAt?: Date
  lease?: { id: string; until: Date }
}

export const slackRecovery = (): Collection<RecoveryRow> =>
  db().collection<RecoveryRow>('mexerica_inbox_slack_recovery')

let index: Promise<unknown> | null = null

export function recoveryReady(): Promise<unknown> {
  index ??= Promise.all([
    slackRecovery().createIndex({ accountId: 1 }, { unique: true }),
    slackRecovery().createIndex({ teamId: 1, userId: 1 }),
    slackRecovery().createIndex({ userId: 1 }),
  ]).catch((error: unknown) => {
    index = null
    throw error
  })

  return index
}

/** The sign of life, for every Slack account or for one. A new account counts from its creation. */
export async function beat(now: number, accountId?: string): Promise<void> {
  await recoveryReady()
  const accounts = await inboxAccounts()
    .find({ source: 'slack', ...(accountId && { _id: new ObjectId(accountId) }) })
    .project<Owner & { _id: { toHexString(): string }; status: string; createdAt: Date }>({
      teamId: 1,
      userId: 1,
      membership: 1,
      status: 1,
      createdAt: 1,
    })
    .toArray()
  const at = new Date(now)

  for (const { _id, teamId, userId, membership, status, createdAt } of accounts) {
    const id = _id.toHexString()

    await slackRecovery().updateOne(
      { accountId: id },
      { $setOnInsert: { teamId, userId, membership, aliveAt: createdAt, broken: false, gaps: [] } },
      { upsert: true },
    )
    if (status !== 'active') {
      await slackRecovery().updateOne({ accountId: id }, { $set: { broken: true } })
      continue
    }
    // One update, so of two processes only the first sees the silence.
    await slackRecovery().updateOne({ accountId: id }, [
      {
        $set: {
          gaps: {
            $cond: [
              {
                $or: ['$broken', { $gt: [{ $subtract: [at, '$aliveAt'] }, SILENCE_MS] }],
              },
              { $concatArrays: ['$gaps', [{ from: '$aliveAt', to: at }]] },
              '$gaps',
            ],
          },
          aliveAt: { $max: ['$aliveAt', at] },
          broken: false,
        },
      },
    ])
  }
}

export const markBroken = (accountIds: string[]) =>
  slackRecovery().updateMany({ accountId: { $in: accountIds } }, { $set: { broken: true } })

export const addGap = (accountIds: string[], gap: Interval) =>
  slackRecovery().updateMany({ accountId: { $in: accountIds } }, { $push: { gaps: gap } })

export type GapNotice = { from: string; to: string; recovering: boolean; truncated: boolean }

export function noticeOf(row: RecoveryRow | null): GapNotice | undefined {
  if (!row || (row.gaps.length === 0 && !row.plan)) return undefined
  const { plan, gaps } = row
  const starts = [...gaps.map((gap) => gap.from), ...(plan ? [plan.noticeFrom] : [])]
  const ends = [...gaps.map((gap) => gap.to), ...(plan ? [plan.noticeTo] : [])]

  return {
    from: new Date(Math.min(...starts.map(Number))).toISOString(),
    to: new Date(Math.max(...ends.map(Number))).toISOString(),
    recovering: gaps.length > 0 || plan?.targets.some((target) => !target.done) === true,
    truncated: plan?.truncated === true,
  }
}

/** The person saw the notice of a finished recovery, up to `until`. */
export async function acknowledgeGap(accountId: string, until: Date): Promise<void> {
  await recoveryReady()
  await slackRecovery().updateOne(
    {
      accountId,
      gaps: { $size: 0 },
      'plan.noticeTo': { $lte: until },
      'plan.targets': { $not: { $elemMatch: { done: false } } },
    },
    { $unset: { plan: '' } },
  )
}
