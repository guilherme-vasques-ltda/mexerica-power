// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { ObjectId } from 'mongodb'

import { db, withTransaction } from '@/lib/db'
import { getTeamMembership } from '@/lib/identity'
import { collectQuotes, verifiedQuotes } from '@/mexerica/memory-control/evidence'
import { allows, preferences, settings, stale } from '@/mexerica/memory-control/settings'

import { history, manage, missing, revise } from './governance'
import { inMemoryPool } from './pool'
import { asItem, proposalId, propose } from './proposals-review'
import { agentMemories, LIVE_RECORD_FILTER } from './shared'

import type { Proposal } from './proposals-review'
import type { MemoryControls, ReviewItem } from '@/lib/agent/memory-slots/types-records'
import type { Owner, Preferences } from '@/mexerica/memory-control/settings'
import type { ClientSession } from 'mongodb'

const queue = () => db().collection<Proposal>('mexerica_memory_reviews')
const PAGE = 8
const personal = ({ userId, teamId }: Owner) => ({
  ownerUserId: userId,
  teamId,
  scope: 'personal' as const,
  restrictedToSessionId: { $exists: false },
  ...LIVE_RECORD_FILTER,
})

async function allowed(owner: Owner, session?: ClientSession) {
  const prefs = await preferences(owner, session)

  if (!prefs.paused && prefs.reviewEnabled && (await getTeamMembership(owner.userId, owner.teamId)))
    return prefs
}

/** One bounded page per pass, ordered on a stable key. The cursor wraps so
 * previously reviewed records are revisited as messages change or facts age. */
async function scan(owner: Owner) {
  const account = await settings().findOne({
    userId: owner.userId,
    teamId: owner.teamId,
    reviewEnabled: true,
    paused: false,
  })

  if (!account || !(await getTeamMembership(owner.userId, owner.teamId))) return
  const rows = await agentMemories()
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
  const quotes = rows.length
    ? await collectQuotes(
        owner,
        account,
        rows.map((r) => r.conversationId!),
      )
    : []

  // A concurrent disable, pause or source exclusion invalidates the entire
  // page. Re-reading a page cannot re-open a dismissal for unchanged evidence.
  await withTransaction(async (session) => {
    const claimed = await settings().updateOne(
      {
        _id: account._id,
        revision: account.revision,
        reviewEnabled: true,
        paused: false,
        cursor: account.cursor ?? { $exists: false },
      },
      rows.length === PAGE
        ? { $set: { cursor: rows.at(-1)!._id, reviewedAt: new Date() } }
        : { $set: { reviewedAt: new Date() }, $unset: { cursor: '' } },
      { session },
    )

    if (!claimed.matchedCount) return
    for (const row of rows) {
      const item = propose(row, rows, quotes)

      if (!item) continue
      const _id = proposalId(owner, item)
      const current = await agentMemories().findOne(
        {
          ...personal(owner),
          _id: row._id,
          revision: row.revision ?? { $exists: false },
        },
        { session, projection: { _id: 1 } },
      )

      if (!current) continue
      await queue().deleteMany(
        {
          userId: owner.userId,
          teamId: owner.teamId,
          memoryId: item.memoryId,
          state: 'pending',
          _id: { $ne: _id },
        },
        { session },
      )
      await queue().updateOne(
        { _id },
        {
          $setOnInsert: {
            userId: owner.userId,
            teamId: owner.teamId,
            ...item,
            state: 'pending',
            createdAt: new Date(),
          },
        },
        { upsert: true, session },
      )
    }
  })
}

async function resolve(owner: Owner, prefs: Preferences, p: Proposal, session?: ClientSession) {
  const ids = [p.memoryId, ...(p.otherId ? [p.otherId] : [])].map((id) => new ObjectId(id))
  const rows = await agentMemories()
    .find({ ...personal(owner), _id: { $in: ids } }, { session, projection: { hybridVector: 0 } })
    .toArray()
  const row = rows.find((r) => r._id.equals(ids[0]))

  if (
    !row?.conversationId ||
    !allows(prefs, row.conversationId) ||
    p.revision !== (row.revision ?? 0)
  )
    return
  const quotes = await verifiedQuotes(owner, prefs, p.refs, session)

  if (!quotes) return
  const item = propose(row, rows, quotes)

  if (!item || proposalId(owner, item) !== p._id) return

  return { item: asItem(p, quotes), text: row.text }
}

async function list(owner: Owner, state: 'pending' | 'candidate') {
  const prefs = await allowed(owner)

  if (!prefs) return []
  const rows = await queue()
    .find({ userId: owner.userId, teamId: owner.teamId, state })
    .sort({ createdAt: -1 })
    .limit(16)
    .toArray()
  const result: { item: ReviewItem; text: string }[] = []

  for (const p of rows) {
    const verified = await resolve(owner, prefs, p)

    if (verified) result.push(verified)
    else if (state === 'pending') await queue().deleteOne({ _id: p._id, state: 'pending' })
  }

  return (await allowed(owner))?.revision === prefs.revision ? result : []
}

const decide: MemoryControls['decide'] = async (owner, _id, revision, action) => {
  let outcome: Awaited<ReturnType<MemoryControls['decide']>> = 'dismissed'

  await inMemoryPool({ ...owner, scope: 'personal' }, async (session) => {
    const account = await allowed(owner, session)

    if (!account) missing()
    const p = await queue().findOne(
      { _id, userId: owner.userId, teamId: owner.teamId },
      { session },
    )

    if (!p) missing()
    if (p.revision !== revision || p.state !== 'pending') stale()
    const verified = await resolve(owner, account, p, session)

    if (!verified) stale()
    const candidate = action === 'accept' && p.kind === 'recurring'
    const result = await queue().updateOne(
      { _id, state: 'pending' },
      { $set: { state: candidate ? 'candidate' : 'dismissed' } },
      { session },
    )

    if (!result.matchedCount) stale()
    const lock = await settings().updateOne(
      { teamId: owner.teamId, userId: owner.userId, revision: account.revision },
      { $set: { nextReview: new Date(Date.now() + 3600000) } },
      { session },
    )

    if (!lock.matchedCount) stale()
    if (action === 'dismiss' || candidate) {
      outcome = candidate ? 'candidate' : 'dismissed'

      return
    }
    const text = verified.item.suggestedText

    await revise(
      { ...owner, scope: 'personal', memoryId: p.memoryId },
      text ? { revision, action: 'correct', text } : { revision, action: 'archive' },
      session,
      true,
    )
    outcome = text ? 'corrected' : 'archived'
  })

  return outcome
}

export const controls: MemoryControls = {
  history,
  manage,
  scan,
  decide,
  async reviews(owner) {
    await scan(owner)

    return (await list(owner, 'pending')).map(({ item }) => item)
  },
  async candidates(owner) {
    return (await list(owner, 'candidate')).map(
      ({ item: { revision, memoryId, evidence }, text }) => ({
        revision,
        memoryId,
        evidence,
        text,
      }),
    )
  },
}
