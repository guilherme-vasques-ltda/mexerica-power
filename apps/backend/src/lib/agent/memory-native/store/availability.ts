// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { allows, preferences } from '@/mexerica/memory-control/settings'
import { projectBotOfSession } from '@/mexerica/projects/bot-wall'
import { reservedViewFor } from '@/mexerica/reserved-bots/boundary'

import type { AgentMemoryRecord, AgentTeamMemory } from '../types'
import type { Filter } from 'mongodb'

/** Eligibility precedes search ranking, lookup and profile selection. History and
 * the owner's management list intentionally remain accessible to correct mistakes. */
export async function availableTo(
  userId: string,
  teamId: string | null | undefined,
  sessionId?: string,
): Promise<Filter<AgentMemoryRecord>> {
  const prefs = teamId ? await preferences({ userId, teamId }) : null

  if (prefs && !allows(prefs, sessionId ?? '')) return { _id: { $in: [] } }
  const walled =
    teamId && sessionId
      ? await reservedViewFor(teamId, sessionId).then((v) => [...v.roots, ...v.hide])
      : []
  // Mexerica (MEP-1974): a project's Bot, and what it opened, get the team's memories and their own.
  const inProject = sessionId ? await projectBotOfSession(sessionId) : null
  const ignored = [...(prefs ? [...prefs.ignoredSources, ...prefs.temporaryTasks] : []), ...walled]

  return {
    $and: [
      { $or: [{ validUntil: { $exists: false } }, { validUntil: { $gt: new Date() } }] },
      { $or: [{ feedback: { $exists: false } }, { feedback: 'useful' }] },
      ...(inProject
        ? [{ $or: [{ scope: 'team' as const }, { restrictedToSessionId: sessionId }] }]
        : []),
    ],
    ...(ignored.length ? { conversationId: { $nin: ignored } } : {}),
  }
}

export type PlaybookViewer = { userId: string; conversationId?: string }

/** A Playbook's title, instructions and index can all derive from any case.
 * Exclude the entire document before ranking or paging if any case is hidden.
 * Pausing blocks model reads while the human can still manage team records. */
export async function playbookScope(
  teamId: string,
  viewer: PlaybookViewer,
  mode: 'recall' | 'manage' = 'recall',
): Promise<Filter<AgentTeamMemory>> {
  const prefs = await preferences({ teamId, userId: viewer.userId })

  if (mode === 'recall' && !allows(prefs, viewer.conversationId ?? ''))
    return { teamId: { $in: [] } }
  const ignored = [...prefs.ignoredSources, ...prefs.temporaryTasks]

  return { teamId, ...(ignored.length ? { 'capsules.conversationId': { $nin: ignored } } : {}) }
}
