// Knowing when nothing was being received. While this server runs and an account can be read, a
// sign of life is written for it every few seconds. A longer silence, a lost authorization or a
// delivery that failed here is an interval to recover, with its cursors. Ids and times only.
import { ObjectId } from 'mongodb'

import { db } from '@/lib/db'
import { isDuplicateKey } from '@/mexerica/duplicate-key'

import { inUse } from '../pilot'
import { inboxAccounts } from '../store'

import { memory } from './memory'
import { slackSweeps } from './sweep-store'

import type { InboxAccountRow, Owner } from '../store'
import type { Collection } from 'mongodb'

export const BEAT_MS = 15_000
/**
 * Slack delivers again almost at once, after a minute and after five: a silence shorter than the
 * last one loses nothing.
 */
export const SILENCE_MS = 4 * 60_000
/** How long the notice of a finished recovery stays if nobody puts it away. */
export const NOTICE_MS = 24 * 60 * 60_000

/** Read past both ends: Slack's clock is not this one, and a repeat changes nothing. */
export const MARGIN_MS = 60_000

export type Interval = { from: Date; to: Date }

export type SweepPlan = Interval & {
  /** The whole interval the person is told about. */
  noticeFrom: Date
  noticeTo: Date
  /** Part of it could not be read: older than the window, or past the page cap. */
  truncated: boolean
  finishedAt?: Date
}

export type RecoveryRow = Owner & {
  accountId: string
  aliveAt: Date
  /** The authorization was lost: what follows the last sign of life was not received. */
  broken: boolean
  /** Intervals not planned yet. */
  gaps: Interval[]
  plan?: SweepPlan
  /** How many times it was planned. */
  planned?: number
  /** The last time a call with its token worked: the token held at least until then. */
  provenAt?: Date
  /** When the token was last asked about. */
  checkedAt?: Date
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

type Watched = Pick<InboxAccountRow, keyof Owner | '_id' | 'status' | 'createdAt'>

/** A row for each account that has none yet. */
async function watch(accounts: Watched[]) {
  const ids = accounts.map(({ _id }) => _id.toHexString())
  const known = new Set(await slackRecovery().distinct('accountId', { accountId: { $in: ids } }))
  const fresh = accounts.filter(({ _id }) => !known.has(_id.toHexString()))

  if (fresh.length === 0) return
  const rows = fresh.map(({ _id, teamId, userId, membership, createdAt }) => ({
    accountId: _id.toHexString(),
    teamId,
    userId,
    membership,
    aliveAt: createdAt,
    provenAt: createdAt,
    broken: false,
    gaps: [],
  }))

  await slackRecovery()
    .insertMany(rows, { ordered: false })
    .catch((error: unknown) => {
      // Another process made it first.
      if (!isDuplicateKey(error)) throw error
    })
}

/** The sign of life, for every Slack account or for one. A new account counts from its creation. */
export async function beat(now: number, accountId?: string): Promise<void> {
  await recoveryReady()
  const accounts = await inboxAccounts()
    .find({ source: 'slack', ...(accountId && { _id: new ObjectId(accountId) }) })
    .project<Watched>({ teamId: 1, userId: 1, membership: 1, status: 1, createdAt: 1 })
    .toArray()
  const idsOf = (active: boolean) =>
    accounts.filter((account) => inUse(account) === active).map(({ _id }) => _id.toHexString())
  const at = new Date(now)
  const silent = { $gt: [{ $subtract: [at, '$aliveAt'] }, SILENCE_MS] }

  // A token that ended did so at some point after it last worked, not when that was found out.
  const since = {
    $cond: ['$broken', { $min: [{ $ifNull: ['$provenAt', '$aliveAt'] }, '$aliveAt'] }, '$aliveAt'],
  }

  await watch(accounts)
  await slackRecovery().updateMany(
    { accountId: { $in: idsOf(false) }, broken: false },
    { $set: { broken: true } },
  )
  // One update per row, so of two processes only the first sees the silence.
  await slackRecovery().updateMany({ accountId: { $in: idsOf(true) } }, [
    {
      $set: {
        gaps: {
          $cond: [
            { $or: ['$broken', silent] },
            { $concatArrays: ['$gaps', [{ from: since, to: at }]] },
            '$gaps',
          ],
        },
        aliveAt: { $max: ['$aliveAt', at] },
        broken: false,
      },
    },
  ])
  // A recovery that read everything stops being news on its own.
  await slackRecovery().updateMany(
    {
      gaps: { $size: 0 },
      'plan.truncated': false,
      'plan.finishedAt': { $lte: new Date(now - NOTICE_MS) },
    },
    { $unset: { plan: '' } },
  )
}

/** Marks finished the recoveries nothing is left to read for. */
export async function noteFinished(now: number) {
  // Read before the queue, so that one planned again in between is left open.
  const open = await slackRecovery()
    .find({ gaps: { $size: 0 }, plan: { $exists: true }, 'plan.finishedAt': { $exists: false } })
    .project<Pick<RecoveryRow, 'accountId' | 'planned'>>({ accountId: 1, planned: 1 })
    .toArray()
  const waiting = new Set(await slackSweeps().distinct('need'))

  for (const { accountId, planned } of open) {
    if (waiting.has(accountId)) continue
    await slackRecovery().updateOne(
      { accountId, planned, gaps: { $size: 0 }, 'plan.finishedAt': { $exists: false } },
      { $set: { 'plan.finishedAt': new Date(now) } },
    )
  }
}

/** Proofs are written at most this often for an account. */
const PROOF_MS = 60_000
const proven = memory<true>(PROOF_MS, 10_000)

export async function noteProof(accountId: string, now: number) {
  if (proven.get(accountId, now)) return
  proven.set(accountId, true, now)
  // Not while a loss is still to be turned into an interval: it starts at the last proof before.
  await slackRecovery().updateOne(
    { accountId, broken: false },
    { $max: { provenAt: new Date(now) } },
  )
}

export const markBroken = (accountIds: string[]) =>
  slackRecovery().updateMany({ accountId: { $in: accountIds } }, { $set: { broken: true } })

export const addGap = (accountIds: string[], gap: Interval) =>
  slackRecovery().updateMany({ accountId: { $in: accountIds } }, { $push: { gaps: gap } })

/** An interval handed back to be read again, never an empty one. */
export const giveBack = (accountIds: string[], from: number, to: number) =>
  addGap(accountIds, { from: new Date(from - MARGIN_MS), to: new Date(to + MARGIN_MS) })

export type GapNotice = { from: string; to: string; recovering: boolean; truncated: boolean }

export function noticeOf(row: RecoveryRow | null): GapNotice | undefined {
  if (!row || (row.gaps.length === 0 && !row.plan)) return undefined
  const { plan, gaps } = row
  const starts = [...gaps.map((gap) => gap.from), ...(plan ? [plan.noticeFrom] : [])]
  const ends = [...gaps.map((gap) => gap.to), ...(plan ? [plan.noticeTo] : [])]

  return {
    from: new Date(Math.min(...starts.map(Number))).toISOString(),
    to: new Date(Math.max(...ends.map(Number))).toISOString(),
    recovering: gaps.length > 0 || (plan !== undefined && plan.finishedAt === undefined),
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
      'plan.finishedAt': { $exists: true },
    },
    { $unset: { plan: '' } },
  )
}
