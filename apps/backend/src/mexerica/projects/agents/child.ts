// Work opened from a cited Agent's side conversation (MEP-2961) carries its mark and is held to
// the project on its own, not through the conversation above it.
import { agentConversations } from '@/lib/agent/db/shared'

import { holdToProject } from '../held-limit'

export async function visitBelow({
  sessionId,
  parentSessionId,
  userId,
  teamId,
}: {
  sessionId: string
  parentSessionId?: string
  userId: string
  teamId?: string
}) {
  if (!parentSessionId || !teamId) return undefined
  const parent = await agentConversations().findOne(
    { sessionId: parentSessionId, userId, teamId },
    { projection: { projectVisit: 1 } },
  )
  const visit = parent?.projectVisit

  if (visit) await holdToProject({ sessionId, teamId, userId, projectId: visit.projectId })

  return visit
}
