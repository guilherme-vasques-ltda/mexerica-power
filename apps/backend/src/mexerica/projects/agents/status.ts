// Where each cited Agent's answer stands (MEP-2961). Reading it also copies an answer left behind
// by a restart, and says which Agent is waiting for its person.
import { agentConversations } from '@/lib/agent/db/shared'

import { requireProject } from './access'
import { settleCited } from './settle'
import { projectCited } from './store'

import type { Scope } from './members'

const SHOWN_MS = 24 * 60 * 60 * 1000

export async function citedStatus(scope: Scope) {
  await requireProject(scope)
  const { teamId, userId, projectId } = scope
  const recent = {
    teamId,
    userId,
    projectId,
    state: { $in: ['running' as const, 'failed' as const] },
    createdAt: { $gt: new Date(Date.now() - SHOWN_MS) },
  }

  for (const visitId of await projectCited().distinct('visitId', { ...recent, state: 'running' }))
    if (visitId) await settleCited(visitId, { mayFail: true })
  const docs = await projectCited().find(recent).sort({ createdAt: 1 }).limit(50).toArray()
  const waiting = new Set(
    (
      await agentConversations()
        .find(
          {
            teamId,
            userId,
            sessionId: { $in: docs.map((doc) => doc.visitId) },
            'inputRequests.0': { $exists: true },
          },
          { projection: { sessionId: 1 } },
        )
        .toArray()
    ).map((one) => one.sessionId),
  )

  return docs.map(({ messageId, agentId, visitId, state }) => ({
    messageId,
    agentId,
    sessionId: visitId,
    state: state === 'running' && waiting.has(visitId) ? ('waiting' as const) : state,
  }))
}
