// Whether a message waiting for a cited Agent's side conversation may still run (MEP-2961): asked
// again as its turn starts, since the Agent may have left or the project been shared meanwhile.
import { privateProject } from './access'
import { callableAgent, isProjectMember } from './members'
import { citedMessageId, projectCited } from './store'

import type { PendingUserMessage } from '@/lib/agent/pending-messages'
import type { AgentConversation } from '@/lib/agent/db/shared'

export async function isCitedDelivery(
  target: AgentConversation,
  item: PendingUserMessage,
): Promise<boolean> {
  const { userId, teamId, botTopicOf, projectVisit, sessionId } = target

  if (!projectVisit || !botTopicOf || !teamId || item.actorUserId !== userId) return false
  const scope = { userId, teamId, projectId: projectVisit.projectId }
  const waiting = await projectCited()
    .find({ visitId: sessionId, state: 'running', agentId: botTopicOf, userId })
    .toArray()

  if (!waiting.some((doc) => citedMessageId(doc.messageId) === item.id)) return false

  return Boolean(
    (await privateProject(scope)) &&
    (await isProjectMember(scope, botTopicOf)) &&
    (await callableAgent(botTopicOf, scope)),
  )
}
