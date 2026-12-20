// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { errorSigsOf } from '../error-sig'
import { buildCjkSearchText } from '../search-text'

import { teamMemories } from './shared'

import type { AgentTeamMemory, AgentTeamMemoryProposal } from '../types'
import type { ClientSession, ObjectId } from 'mongodb'

export const SUPERSEDE_TARGET_UNAVAILABLE = Symbol('supersede target unavailable')

// Insert the memory doc for a claimed proposal if it does not exist yet.
// Idempotent (fixed _id): re-publish after a crash between claim and insert
// repairs the missing doc; a duplicate-key race is benign.
export async function ensurePublishedMemory(
  proposal: AgentTeamMemoryProposal,
  memoryId: ObjectId,
  publisherUserId: string,
  session?: ClientSession,
): Promise<ObjectId | null | typeof SUPERSEDE_TARGET_UNAVAILABLE> {
  const existing = await teamMemories().findOne(
    { _id: memoryId },
    { session, projection: { _id: 1 } },
  )

  if (existing) return null
  const now = new Date()
  const searchText = buildCjkSearchText([
    proposal.draftGene.title,
    ...proposal.draftGene.triggerSignals,
    proposal.draftCapsule.problem,
    proposal.draftCapsule.rootCause,
  ])
  const errorSigs = errorSigsOf([
    proposal.draftCapsule.problem,
    proposal.draftCapsule.rootCause,
    ...proposal.draftGene.triggerSignals,
  ])
  // Recheck the live predecessor before publishing a new revision.
  let lineageId = memoryId.toHexString()
  let revision = 1
  let supersedesId: ObjectId | undefined

  if (proposal.supersedesMemoryId) {
    const prior = await teamMemories().findOne(
      {
        _id: proposal.supersedesMemoryId,
        teamId: proposal.teamId,
        status: { $in: ['active', 'needs_review'] },
      },
      { session, projection: { lineageId: 1, revision: 1 } },
    )

    if (!prior) return SUPERSEDE_TARGET_UNAVAILABLE
    lineageId = prior.lineageId
    revision = prior.revision + 1
    supersedesId = prior._id
  }
  const memory: AgentTeamMemory = {
    _id: memoryId,
    teamId: proposal.teamId,
    lineageId,
    status: 'active',
    revision,
    gene: proposal.draftGene,
    capsules: [proposal.draftCapsule],
    createdBy: proposal.userId,
    createdAt: now,
    updatedBy: publisherUserId,
    updatedAt: now,
    ...(supersedesId ? { supersedesId } : {}),
    ...(searchText ? { searchText } : {}),
    ...(errorSigs.length ? { errorSigs } : {}),
  }

  try {
    await teamMemories().insertOne(memory, { session })
  } catch (err) {
    // Lost the insert race: the winner owns the lineage and its retirement.
    if (!session && (err as { code?: number }).code === 11000) return null
    throw err
  }
  // Retire the predecessor within the same publication transaction.
  if (supersedesId) {
    const retired = await teamMemories().updateOne(
      { _id: supersedesId, status: { $in: ['active', 'needs_review'] } },
      {
        $set: { status: 'superseded', updatedBy: publisherUserId, updatedAt: new Date() },
        $unset: { hybridVector: '' },
      },
      { session },
    )

    return retired.modifiedCount > 0 ? supersedesId : null
  }

  return null
}
