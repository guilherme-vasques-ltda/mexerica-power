// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { ObjectId } from 'mongodb'

import { allows, stale } from '@/mexerica/memory-control/settings'

import { confirmedAt } from '../freshness'

import { checks, manageMany } from './checks'
import { history, manage, missing } from './governance'
import { asItem, proposalId, propose } from './proposals-review'
import { dream } from './reviews-dreaming'
import { defaultReviewDeps, personal, scanWithDeps } from './reviews-scan'

import type { Proposal } from './proposals-review'
import type { ReviewDeps } from './reviews-scan'
import type { MemoryControls, ReviewItem } from '@/lib/agent/memory-slots/types-records'
import type { Owner, Preferences } from '@/mexerica/memory-control/settings'
import type { ClientSession } from 'mongodb'

export type { ReviewDeps } from './reviews-scan'

async function allowed(owner: Owner, deps: ReviewDeps, session?: ClientSession) {
  const prefs = await deps.preferences(owner, session)

  if (
    !prefs.paused &&
    (prefs.reviewEnabled || prefs.dreamingEnabled) &&
    (await deps.getTeamMembership(owner.userId, owner.teamId))
  )
    return prefs
}

async function resolveWithDeps(
  owner: Owner,
  prefs: Preferences,
  p: Proposal,
  deps: ReviewDeps,
  session?: ClientSession,
) {
  const ids = [p.memoryId, ...(p.otherId ? [p.otherId] : [])].map((id) => new ObjectId(id))
  const rows = await deps
    .agentMemories()
    .find({ ...personal(owner), _id: { $in: ids } }, { session, projection: { hybridVector: 0 } })
    .toArray()
  const row = rows.find((r) => r._id.equals(ids[0]))

  if (
    !row?.conversationId ||
    row.feedback === 'wrong' ||
    !allows(prefs, row.conversationId) ||
    p.revision !== (row.revision ?? 0)
  )
    return
  const quotes = await deps.verifiedQuotes(owner, prefs, p.refs, session, confirmedAt(row))

  if (!quotes) return
  const item = propose(row, rows, quotes, deps.now())

  if (!item || proposalId(owner, item) !== p._id) return

  return { item: asItem(p, quotes), text: row.text }
}

const LIST_LIMIT = 16
const LIST_MAX_PAGES = 4

function fetchQueuePage(
  owner: Owner,
  state: 'pending' | 'candidate',
  cursor: { createdAt: Date; _id: string } | undefined,
  deps: ReviewDeps,
) {
  const after = cursor
    ? {
        $or: [
          { createdAt: { $lt: cursor.createdAt } },
          { createdAt: cursor.createdAt, _id: { $lt: cursor._id } },
        ],
      }
    : {}

  return deps
    .queue()
    .find({ userId: owner.userId, teamId: owner.teamId, state, ...after })
    .sort({ createdAt: -1, _id: -1 })
    .limit(LIST_LIMIT)
    .toArray()
}

async function prunePendingBatch(
  owner: Owner,
  proposals: Proposal[],
  prefs: Preferences,
  deps: ReviewDeps,
): Promise<boolean> {
  return deps.inMemoryPool({ ...owner, scope: 'personal' }, async (session) => {
    const current = await allowed(owner, deps, session)

    if (!current) return false
    if (current.revision !== prefs.revision) return false
    const confirmed: Proposal[] = []

    for (const p of proposals) {
      if (!(await resolveWithDeps(owner, current, p, deps, session))) confirmed.push(p)
    }
    if (!confirmed.length) return true
    const lock = await deps.settings().updateOne(
      {
        userId: owner.userId,
        teamId: owner.teamId,
        revision: prefs.revision,
        ...(prefs.dreamingEnabled ? { dreamingEnabled: true } : { reviewEnabled: true }),
        paused: false,
      },
      { $inc: { pruneSeq: 1 } },
      { session },
    )

    if (!lock.matchedCount) return false
    for (const p of confirmed) {
      await deps.queue().deleteOne(
        {
          _id: p._id,
          userId: owner.userId,
          teamId: owner.teamId,
          state: 'pending',
          revision: p.revision,
        },
        { session },
      )
    }

    return true
  })
}

async function resolvePage(
  owner: Owner,
  prefs: Preferences,
  rows: Proposal[],
  remaining: number,
  deps: ReviewDeps,
) {
  const verified: { item: ReviewItem; text: string }[] = []
  const invalid: Proposal[] = []

  for (const p of rows) {
    const hit = await resolveWithDeps(owner, prefs, p, deps)

    if (hit) {
      verified.push(hit)
      if (verified.length >= remaining) break
    } else {
      invalid.push(p)
    }
  }

  return { verified, invalid }
}

async function listWithDeps(owner: Owner, state: 'pending' | 'candidate', deps: ReviewDeps) {
  const prefs = await allowed(owner, deps)

  if (!prefs) return []
  const result: { item: ReviewItem; text: string }[] = []
  const maxPages = state === 'pending' ? LIST_MAX_PAGES : Number.POSITIVE_INFINITY
  let cursor: { createdAt: Date; _id: string } | undefined

  for (let page = 0; page < maxPages && result.length < LIST_LIMIT; page++) {
    const rows = await fetchQueuePage(owner, state, cursor, deps)

    if (!rows.length) break
    const { verified, invalid } = await resolvePage(
      owner,
      prefs,
      rows,
      LIST_LIMIT - result.length,
      deps,
    )

    result.push(...verified)
    if (
      state === 'pending' &&
      invalid.length &&
      !(await prunePendingBatch(owner, invalid, prefs, deps))
    )
      return []
    const last = rows.at(-1)

    if (!last || rows.length < LIST_LIMIT) break
    cursor = { createdAt: last.createdAt, _id: last._id }
  }

  return (await allowed(owner, deps))?.revision === prefs.revision ? result : []
}

async function decideWithDeps(
  owner: Owner,
  _id: string,
  revision: number,
  action: 'accept' | 'dismiss',
  deps: ReviewDeps,
): Promise<Awaited<ReturnType<MemoryControls['decide']>>> {
  let outcome: Awaited<ReturnType<MemoryControls['decide']>> = 'dismissed'

  await deps.inMemoryPool({ ...owner, scope: 'personal' }, async (session) => {
    const account = await allowed(owner, deps, session)

    if (!account) missing()
    const p = await deps
      .queue()
      .findOne({ _id, userId: owner.userId, teamId: owner.teamId }, { session })

    if (!p) missing()
    if (p.revision !== revision || p.state !== 'pending') stale()
    const verified = await resolveWithDeps(owner, account, p, deps, session)

    if (!verified) stale()
    const candidate = action === 'accept' && p.kind === 'recurring'
    const result = await deps
      .queue()
      .updateOne(
        { _id, userId: owner.userId, teamId: owner.teamId, state: 'pending' },
        { $set: { state: candidate ? 'candidate' : 'dismissed' } },
        { session },
      )

    if (!result.matchedCount) stale()
    const lock = await deps.settings().updateOne(
      {
        teamId: owner.teamId,
        userId: owner.userId,
        revision: account.revision,
        ...(account.dreamingEnabled ? { dreamingEnabled: true } : { reviewEnabled: true }),
        paused: false,
      },
      { $set: { nextReview: new Date(deps.now().getTime() + 3600000) }, $inc: { reviewSeq: 1 } },
      { session },
    )

    if (!lock.matchedCount) stale()
    if (action === 'dismiss' || candidate) {
      outcome = candidate ? 'candidate' : 'dismissed'

      return
    }
    const text = verified.item.suggestedText

    await deps.revise(
      { ...owner, scope: 'personal', memoryId: p.memoryId },
      text ? { revision, action: 'correct', text } : { revision, action: 'archive' },
      session,
      true,
    )
    outcome = text ? 'corrected' : 'archived'
  })

  return outcome
}

export function createReviewControls(overrides: Partial<ReviewDeps> = {}): MemoryControls {
  const deps: ReviewDeps = { ...defaultReviewDeps, ...overrides }

  return {
    history,
    manage,
    manageMany,
    checks,
    scan: (owner, expected) =>
      expected?.dreamClaim
        ? dream(owner, deps, expected.dreamClaim, expected.revision)
        : scanWithDeps(owner, deps, expected),
    decide: (owner, _id, revision, action) => decideWithDeps(owner, _id, revision, action, deps),
    async reviews(owner) {
      await scanWithDeps(owner, deps)

      return (await listWithDeps(owner, 'pending', deps)).map(({ item }) => item)
    },
    async candidates(owner) {
      return (await listWithDeps(owner, 'candidate', deps)).map(
        ({ item: { revision, memoryId, evidence }, text }) => ({
          revision,
          memoryId,
          evidence,
          text,
        }),
      )
    },
  }
}

export const controls: MemoryControls = createReviewControls()
