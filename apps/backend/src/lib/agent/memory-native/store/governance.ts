// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { ObjectId } from 'mongodb'

import { AppError } from '@/lib/errors'
import { getTeamMembership } from '@/lib/identity'
import { invalidateDerived } from '@/mexerica/memory-control/removal'
import { stale } from '@/mexerica/memory-control/settings'

import { originOf } from '../records-api-items'
import { buildCjkSearchText } from '../search-text'

import { inMemoryPool } from './pool'
import { agentMemories, findSecretBearingContent, memoryTextHash } from './shared'

import type { AgentMemoryRecord } from '../types'
import type { ControlViewer, MemoryChange } from '@/lib/agent/memory-slots/types-records'
import type { ClientSession } from 'mongodb'

export function missing(): never {
  throw new AppError(404, 'not_found', 'Memory or proposal not found')
}

async function authorized(viewer: ControlViewer, session?: ClientSession) {
  const { memoryId, scope, userId, teamId } = viewer

  if (!ObjectId.isValid(memoryId)) missing()
  const member = await getTeamMembership(userId, teamId)

  if (!member || (scope === 'team' && member.role === 'VIEWER'))
    throw new AppError(403, 'forbidden', 'Only the owner or a team editor may manage this memory')
  const record = await agentMemories().findOne(
    {
      _id: new ObjectId(memoryId),
      teamId,
      scope,
      ...(scope === 'personal' ? { ownerUserId: userId } : {}),
      restrictedToSessionId: { $exists: false },
      forgottenAt: { $exists: false },
    },
    { session, projection: { hybridVector: 0 } },
  )

  if (!record) missing()

  return record
}

export async function history(viewer: ControlViewer) {
  const record = await authorized(viewer)

  return (record.history ?? []).map(
    ({ revision, at, text, origin, correctedAt, consultationsSince }) => ({
      revision,
      at: at.toISOString(),
      text,
      origin,
      ...(!record.disabledAt && correctedAt && consultationsSince
        ? { consultationWindow: { from: consultationsSince, until: correctedAt } }
        : {}),
    }),
  )
}

async function correct(
  row: AgentMemoryRecord,
  text: string,
  fromReview: boolean,
  session: ClientSession,
) {
  const clean = text.trim()

  if (!clean || clean.length > 2000 || (await findSecretBearingContent(clean)))
    throw new AppError(400, 'invalid_request', 'Provide text without secrets')
  const textHash = memoryTextHash(clean)
  const prior = memoryTextHash(row.text)

  if (clean === row.text) throw new AppError(400, 'invalid_request', 'No change')
  const existing = await agentMemories().findOne(
    {
      _id: { $ne: row._id },
      teamId: row.teamId,
      scope: row.scope,
      restrictedToSessionId: { $exists: false },
      ...(row.scope === 'personal' ? { ownerUserId: row.ownerUserId } : {}),
      $or: [{ textHash }, { retiredHashes: textHash }],
    },
    { session, projection: { _id: 1 } },
  )

  if (existing)
    throw new AppError(409, 'conflict', 'Identical content already exists or was withdrawn')
  const retiredHashes = [...new Set([...(row.retiredHashes ?? []), prior])].filter(
    (h) => h !== textHash,
  )

  if (retiredHashes.length > 2048) throw new AppError(409, 'conflict', 'Too many versions')
  // Old history dates describe the old text, so they cannot start a review window.
  const previous = row.history?.[0]
  const old = {
    revision: row.revision ?? 0,
    text: row.text,
    at: row.updatedAt,
    origin: originOf(row),
    ...(row.scope === 'personal'
      ? {
          correctedAt: new Date(),
          consultationsSince: previous ? previous.correctedAt : row.createdAt,
        }
      : {}),
  }

  row.history = [old, ...(row.history ?? [])].slice(0, 20)
  row.origin = fromReview ? 'review' : 'human'
  row.retiredHashes = retiredHashes
  row.text = clean
  row.textHash = textHash
  row.categories = []
  delete row.title
  delete row.keywords
  delete row.feedback
  delete row.lastVerifiedAt
  delete row.textSearch
  delete row.disabledReason
  const textSearch = buildCjkSearchText([clean])

  if (textSearch) row.textSearch = textSearch
}

function scrub(row: AgentMemoryRecord, now: Date): AgentMemoryRecord {
  return {
    _id: row._id,
    teamId: row.teamId,
    scope: row.scope,
    ownerUserId: row.ownerUserId,
    textHash: memoryTextHash(row.text),
    retiredHashes: row.retiredHashes ?? [],
    text: '',
    categories: [],
    type: 'fact',
    conversationId: null,
    source: 'save_memory',
    disabledAt: now,
    forgottenAt: now,
    createdAt: now,
    updatedAt: now,
  }
}

/** Concurrent saves on old servers could leave multiple live IDs with the same
 * normalized body. A purge covers those IDs and their derived artifacts, but
 * never another owner, team or restricted bot pool. */
async function forgetCopies(
  source: AgentMemoryRecord,
  viewer: ControlViewer,
  now: Date,
  session: ClientSession,
) {
  const hashes = new Set([memoryTextHash(source.text), ...(source.retiredHashes ?? [])])
  const copies = agentMemories().find(
    {
      _id: { $ne: source._id },
      scope: source.scope,
      teamId: source.teamId,
      forgottenAt: { $exists: false },
      ...(source.scope === 'personal' ? { ownerUserId: source.ownerUserId } : {}),
      restrictedToSessionId: { $exists: false },
      $or: [
        { textHash: { $in: [...hashes] } },
        { textHash: { $exists: false } },
        { retiredHashes: { $in: [...hashes] } },
      ],
    },
    { session, projection: { hybridVector: 0 } },
  )

  for await (const row of copies) {
    if (hashes.has(memoryTextHash(row.text))) {
      const clean = scrub(row, now)

      clean.revision = (row.revision ?? 0) + 1
      await agentMemories().replaceOne({ _id: row._id }, clean, { session })
      await invalidateDerived({ ...viewer, memoryId: row._id.toHexString() }, session, true)
    } else if (row.history?.length) {
      const remaining = row.history.filter((h) => !hashes.has(memoryTextHash(h.text)))

      if (remaining.length !== row.history.length)
        await agentMemories().updateOne(
          { _id: row._id },
          { $set: { history: remaining } },
          { session },
        )
    }
  }
}

/** A read and replacement in a Mongo transaction fence concurrent corrections,
 * restores, profile changes and reviews, including records from before revisions. */
export async function revise(
  viewer: ControlViewer,
  change: MemoryChange | { revision: number; action: 'archive' },
  session: ClientSession,
  fromReview = false,
) {
  let row = await authorized(viewer, session)

  if ((row.revision ?? 0) !== change.revision) stale()
  if (row.disabledAt && change.action !== 'forget') missing()
  const priorRevision = row.revision
  const now = new Date()

  switch (change.action) {
    case 'correct':
      await correct(row, change.text, fromReview, session)
      break
    case 'forget':
      await forgetCopies(row, viewer, now, session)
      row = scrub(row, now)
      break
    case 'validity':
      if (change.validUntil) row.validUntil = new Date(change.validUntil)
      else delete row.validUntil
      break
    case 'feedback':
      if (change.feedback) row.feedback = change.feedback
      else delete row.feedback
      if (change.feedback === 'useful') row.lastVerifiedAt = now
      else delete row.lastVerifiedAt
      break
    case 'archive':
      row.disabledAt = now
      row.disabledBy = viewer.userId
      break
  }
  if (
    change.action === 'correct' ||
    row.disabledAt ||
    row.feedback === 'wrong' ||
    (row.validUntil && row.validUntil <= now)
  ) {
    delete row.recallTerms
    delete row.profileSlot
  }
  // Every new revision invalidates derived data, including feedback and expiry changes.
  delete row.hybridVector
  row.revision = change.revision + 1
  // Feedback is an opinion about the text, not an edit of it.
  if (change.action !== 'feedback') row.updatedAt = now
  const written = await agentMemories().replaceOne(
    {
      _id: row._id,
      teamId: viewer.teamId,
      scope: viewer.scope,
      revision: priorRevision ?? { $exists: false },
    },
    row,
    { session },
  )

  if (!written.matchedCount) stale()
  await invalidateDerived(
    { ...viewer, memoryId: row._id.toHexString() },
    session,
    Boolean(row.forgottenAt),
  )
}

export async function manage(viewer: ControlViewer, change: MemoryChange) {
  await inMemoryPool(viewer, (session) => revise(viewer, change, session))
}
