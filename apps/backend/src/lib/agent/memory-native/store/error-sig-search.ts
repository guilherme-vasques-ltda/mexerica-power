// Mexerica: Playbooks whose stored error signature equals the query's, ranked
// ahead of keyword and semantic hits. Same scope as the keyword search, and only
// active Playbooks.
import { computeErrorSig } from '../error-sig'

import { playbookScope } from './availability'
import { teamMemories } from './shared'

import type { PlaybookViewer } from './availability'
import type { AgentTeamMemory } from '../types'
import type { Document } from 'mongodb'

export async function exactErrorMatches(
  teamId: string,
  query: string,
  viewer: PlaybookViewer,
  projection: Document,
  limit: number,
): Promise<AgentTeamMemory[]> {
  const errorSig = computeErrorSig(query)

  if (!errorSig) return []

  return teamMemories()
    .find<AgentTeamMemory>(
      { ...(await playbookScope(teamId, viewer)), status: 'active', errorSigs: errorSig },
      { projection },
    )
    .sort({ updatedAt: -1 })
    .limit(limit)
    .toArray()
}

export function exactFirst(
  exact: AgentTeamMemory[],
  ranked: (AgentTeamMemory & { score?: number })[],
  limit: number,
): (AgentTeamMemory & { score?: number })[] {
  const ids = new Set(exact.map((doc) => doc._id.toHexString()))
  const scored = exact.map((doc) => ({
    ...doc,
    score: ranked.find((hit) => hit._id.equals(doc._id))?.score,
  }))

  return [...scored, ...ranked.filter((hit) => !ids.has(hit._id.toHexString()))].slice(0, limit)
}
