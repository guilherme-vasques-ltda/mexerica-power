// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { ObjectId } from 'mongodb'

import { limitedToProject, withoutHiddenSessions } from '@/lib/identity/token-team-scope'

import { availableTo, playbookScope } from './availability'
import {
  agentMemories,
  LIVE_RECORD_FILTER,
  memoryRecordAccessFilter,
  memorySessionAccessFilter,
  teamMemories,
} from './shared'

import type { PlaybookViewer } from './availability'
import type { AgentMemoryRecord, AgentTeamMemory } from '../types'
import type { Filter } from 'mongodb'

// Keep derived vectors inside the search index even when callers fetch raw rows.
const view = { projection: { hybridVector: 0 } }

/** Mexerica (MEP-1574): a private record of a conversation reserved from the calling agent is not there for it. */
export const notHidden = (filter: Filter<AgentMemoryRecord>): Filter<AgentMemoryRecord> => {
  const hidden = withoutHiddenSessions('conversationId').$nor

  if (!hidden) return filter
  // MEP-1974: nor any of the person's own, for a project's Bot, but what was saved for it alone.
  const own = limitedToProject()
    ? [{ scope: 'personal' as const, restrictedToSessionId: { $exists: false } }]
    : []

  return {
    $and: [
      filter,
      { $nor: [...hidden.map((one) => ({ scope: 'personal' as const, ...one })), ...own] },
    ],
  }
}

export const recordRows = (filter: Filter<AgentMemoryRecord>) =>
  agentMemories().find(notHidden(filter), view)
export const playbookRows = (filter: Filter<AgentTeamMemory>) => teamMemories().find(filter, view)
export const recordRow = (filter: Filter<AgentMemoryRecord>) =>
  agentMemories().findOne(notHidden(filter), view)
export const playbookRow = (filter: Filter<AgentTeamMemory>) => teamMemories().findOne(filter, view)

export async function getTeamMemory(
  teamId: string,
  memoryId: string,
  viewer: PlaybookViewer,
): Promise<AgentTeamMemory | null> {
  if (!ObjectId.isValid(memoryId)) return null

  // Same visibility rule as searchTeamPlaybooks: a rejected or
  // superseded playbook must not be retrievable by remembered id (review).
  // Removed-items listing/restore in records-api use their own queries.
  return playbookRow({
    _id: new ObjectId(memoryId),
    ...(await playbookScope(teamId, viewer)),
    status: { $in: ['active', 'needs_review'] },
  })
}

export async function getMemoryRecord(
  memoryId: string,
  userId: string,
  teamId: string | null | undefined,
  sessionId?: string,
): Promise<AgentMemoryRecord | null> {
  if (!ObjectId.isValid(memoryId)) return null

  return recordRow({
    _id: new ObjectId(memoryId),
    $and: [
      memoryRecordAccessFilter(userId, teamId),
      memorySessionAccessFilter(sessionId),
      await availableTo(userId, teamId, sessionId),
    ],
    ...LIVE_RECORD_FILTER,
  })
}

/** Current guidance for a conversation, with the same recall scope as playbook search. */
export async function listPublishedGuidance({
  teamId,
  userId,
  conversationId,
  limit,
}: {
  teamId: string
  userId: string
  conversationId: string
  limit: number
}) {
  const viewer = await playbookScope(teamId, { userId, conversationId })
  const rows = await playbookRows({ ...viewer, status: 'active' })
    .project<Pick<AgentTeamMemory, '_id' | 'gene' | 'revision'>>({ gene: 1, revision: 1 })
    .sort({ updatedAt: -1 })
    .limit(limit)
    .toArray()

  return rows.map(({ _id, gene, revision }) => ({
    id: _id.toHexString(),
    revision,
    clauses: [
      gene.title,
      ...gene.triggerSignals,
      ...gene.investigationPath.flatMap(({ action, check }) => [action, check]),
      ...gene.traps,
      ...gene.doNotUseWhen,
    ],
  }))
}
