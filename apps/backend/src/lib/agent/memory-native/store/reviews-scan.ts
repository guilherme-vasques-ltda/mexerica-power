// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { db } from '@/lib/db'
import { getTeamMembership } from '@/lib/identity'
import { nightlyEvidence } from '@/mexerica/memory-control/dreaming'
import { collectReviewQuotes, verifiedReviewQuotes } from '@/mexerica/memory-control/evidence'
import { preferences, settings } from '@/mexerica/memory-control/settings'

import { revise } from './governance'
import { inMemoryPool } from './pool'
import { proposalId, propose } from './proposals-review'
import { agentMemories, LIVE_RECORD_FILTER } from './shared'

import type { Draft, Proposal, SimilarDraft } from './proposals-review'
import type { AgentMemoryRecord } from '../types'
import type { ScanFence } from '@/lib/agent/memory-slots/types-records'
import type { Quote } from '@/mexerica/memory-control/evidence'
import type { Owner } from '@/mexerica/memory-control/settings'
import type { ClientSession, Filter } from 'mongodb'

const PAGE = 8

export const queue = () => db().collection<Proposal>('mexerica_memory_reviews')
export const personal = ({ userId, teamId }: Owner) => ({
  ownerUserId: userId,
  teamId,
  scope: 'personal' as const,
  restrictedToSessionId: { $exists: false },
  ...LIVE_RECORD_FILTER,
})

export type ReviewDeps = {
  agentMemories: typeof agentMemories
  collectQuotes: typeof collectReviewQuotes
  getTeamMembership: typeof getTeamMembership
  inMemoryPool: typeof inMemoryPool
  now: () => Date
  preferences: typeof preferences
  queue: typeof queue
  revise: typeof revise
  settings: typeof settings
  verifiedQuotes: typeof verifiedReviewQuotes
}

export const defaultReviewDeps: ReviewDeps = {
  agentMemories,
  collectQuotes: collectReviewQuotes,
  getTeamMembership,
  inMemoryPool,
  now: () => new Date(),
  preferences,
  queue,
  revise,
  settings,
  verifiedQuotes: verifiedReviewQuotes,
}

type ReconcileContext = {
  deps: ReviewDeps
  now: Date
  owner: Owner
  quotes: Quote[]
  rows: AgentMemoryRecord[]
  session: ClientSession
  since?: Date
}

async function verifyOther(ctx: ReconcileContext, otherId: string): Promise<boolean> {
  const { deps, now, owner, rows, session } = ctx
  const other = rows.find((r) => r._id.toHexString() === otherId)

  if (!other) return false
  const liveOther = await deps.agentMemories().findOne(
    {
      ...personal(owner),
      _id: other._id,
      revision: other.revision ?? { $exists: false },
      feedback: { $ne: 'wrong' },
      updatedAt: other.updatedAt,
      origin: other.origin ?? { $exists: false },
    },
    { session, projection: { _id: 1, validUntil: 1 } },
  )

  return Boolean(liveOther && (!liveOther.validUntil || liveOther.validUntil > now))
}

async function clearPendingForRow(
  ctx: ReconcileContext,
  memoryId: string,
  revision?: number,
): Promise<void> {
  const { deps, owner, session } = ctx
  const targets =
    revision === undefined
      ? [{ memoryId }, { otherId: memoryId }]
      : [
          { memoryId, revision },
          { otherId: memoryId, otherRevision: revision },
        ]
  const filter = { $or: targets }

  const scope = { userId: owner.userId, teamId: owner.teamId }

  await deps.queue().deleteMany({ ...scope, state: 'pending', ...filter }, { session })
}

/** A closed item with the same key, or the same kind and evidence, stays closed. */
export async function wasClosed(
  { deps, owner, session }: Pick<ReconcileContext, 'deps' | 'owner' | 'session'>,
  item: Draft | SimilarDraft,
): Promise<boolean> {
  const filter: Filter<{ _id: string }> = {
    userId: owner.userId,
    teamId: owner.teamId,
    memoryId: item.memoryId,
    state: { $ne: 'pending' },
    $or: [{ _id: proposalId(owner, item) }, { kind: item.kind, refs: item.refs }],
  }

  return Boolean(
    await deps.queue().findOne(filter as Filter<Proposal>, { session, projection: { _id: 1 } }),
  )
}

export async function reconcileRow(ctx: ReconcileContext, row: AgentMemoryRecord) {
  const { deps, now, owner, quotes, rows, session, since } = ctx
  const memoryId = row._id.toHexString()
  const rowRevision = row.revision ?? 0
  const live = await deps.agentMemories().findOne(
    {
      ...personal(owner),
      _id: row._id,
    },
    {
      session,
      projection: {
        _id: 1,
        revision: 1,
        feedback: 1,
        origin: 1,
        updatedAt: 1,
        disabledAt: 1,
        forgottenAt: 1,
      },
    },
  )

  if (!live || live.disabledAt || live.forgottenAt || live.feedback === 'wrong') {
    await clearPendingForRow(ctx, memoryId)

    return
  }
  if (
    (live.revision ?? 0) !== rowRevision ||
    live.origin !== row.origin ||
    live.updatedAt.getTime() !== row.updatedAt.getTime()
  ) {
    await clearPendingForRow(ctx, memoryId, rowRevision)

    return
  }
  const item = propose(row, rows, quotes, now)

  if (since && !nightlyEvidence(item, quotes, since)) return
  if (!item) {
    if (row.origin === 'human') {
      await clearPendingForRow(ctx, memoryId, rowRevision)
    } else {
      await deps.queue().deleteMany(
        {
          userId: owner.userId,
          teamId: owner.teamId,
          memoryId,
          revision: rowRevision,
          state: 'pending',
          kind: { $ne: 'duplicate' },
        },
        { session },
      )
    }

    return
  }
  if (item.otherId && !(await verifyOther(ctx, item.otherId))) return
  const _id = proposalId(owner, item)

  if (await wasClosed(ctx, item)) {
    await deps.queue().deleteMany(
      {
        userId: owner.userId,
        teamId: owner.teamId,
        memoryId: item.memoryId,
        state: 'pending',
      },
      { session },
    )

    return
  }
  await deps.queue().deleteMany(
    {
      userId: owner.userId,
      teamId: owner.teamId,
      memoryId: item.memoryId,
      state: 'pending',
      _id: { $ne: _id },
    },
    { session },
  )
  const inserted = await deps.queue().updateOne(
    { _id },
    {
      $setOnInsert: {
        userId: owner.userId,
        teamId: owner.teamId,
        ...item,
        state: 'pending',
        createdAt: now,
      },
    },
    { upsert: true, session },
  )

  return inserted.upsertedCount
}

/** One bounded page per pass, ordered on a stable key. The cursor wraps so
 * previously reviewed records are revisited as messages change or facts age. */
export async function scanWithDeps(
  owner: Owner,
  deps: ReviewDeps,
  expected?: ScanFence,
): Promise<void> {
  const account = await deps.settings().findOne({
    userId: owner.userId,
    teamId: owner.teamId,
    reviewEnabled: true,
    paused: false,
    ...(expected?.revision === undefined ? {} : { revision: expected.revision }),
    ...(expected?.reviewSeq === undefined ? {} : { reviewSeq: expected.reviewSeq }),
  })

  if (!account || !(await deps.getTeamMembership(owner.userId, owner.teamId))) return
  const rows = await deps
    .agentMemories()
    .find(
      {
        ...personal(owner),
        ...(account.cursor ? { _id: { $lt: account.cursor } } : {}),
        conversationId: {
          $type: 'string',
          $nin: [...account.ignoredSources, ...account.temporaryTasks],
        },
      },
      { maxTimeMS: 500, projection: { history: 0, hybridVector: 0 } },
    )
    .sort({ _id: -1 })
    .limit(PAGE)
    .toArray()
  const sources = rows.flatMap((r) => (r.conversationId ? [r.conversationId] : []))
  const quotes = sources.length ? await deps.collectQuotes(owner, account, sources) : []
  const nextCursor = rows.length === PAGE ? rows.at(-1)?._id : undefined

  // A concurrent disable, pause, decision or source exclusion invalidates the
  // entire page. Re-reading a page cannot re-open a dismissal for unchanged evidence.
  await deps.inMemoryPool({ ...owner, scope: 'personal' }, async (session) => {
    if (!(await deps.getTeamMembership(owner.userId, owner.teamId))) return
    const now = deps.now()
    const claimed = await deps.settings().updateOne(
      {
        _id: account._id,
        revision: account.revision,
        reviewEnabled: true,
        paused: false,
        cursor: account.cursor ?? { $exists: false },
        nextReview: account.nextReview ?? { $exists: false },
        reviewSeq: account.reviewSeq ?? { $exists: false },
      },
      nextCursor
        ? {
            $set: { cursor: nextCursor, reviewedAt: now },
            $inc: { reviewSeq: 1 },
          }
        : {
            $set: { reviewedAt: now },
            $unset: { cursor: '' },
            $inc: { reviewSeq: 1 },
          },
      { session },
    )

    if (!claimed.matchedCount) return
    const ctx: ReconcileContext = { deps, now, owner, quotes, rows, session }

    for (const row of rows) await reconcileRow(ctx, row)
  })
}
