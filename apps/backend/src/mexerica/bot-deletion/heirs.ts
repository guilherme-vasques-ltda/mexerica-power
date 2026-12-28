// What a deleted Bot's Tasks keep, written in the transaction that takes the Bot away.
import { NOT_A_BOT } from '@/lib/agent/db/read-state'
import { agentConversations } from '@/lib/agent/db/shared'

import { heldFields } from '../held-access'
import { projectIdOf } from '../projects/github-scope'
import { holdToProject } from '../projects/held-limit'

import type { AgentConversation } from '@/lib/agent/db/shared'
import type { ClientSession } from 'mongodb'

/**
 * They used the selection of what they were under (credentialSource) and were held to its project;
 * without it they keep both. `gone` are the conversations deleted along with the Bot.
 */
export async function keepBelow(
  above: AgentConversation,
  owner: { teamId: string; userId: string },
  gone: string[],
  session: ClientSession,
): Promise<void> {
  const below = { ...owner, parentSessionId: above.sessionId, sessionId: { $nin: gone } }
  // Read outside the transaction, where the Bot and what is above it are still there.
  const project = await projectIdOf(above.sessionId)

  await agentConversations().updateMany({ ...NOT_A_BOT, ...below }, await heldFields(above), {
    session,
  })
  if (!project) return
  const held = await agentConversations()
    .find(
      { ...below, mexericaProjectId: { $exists: false } },
      { session, projection: { sessionId: 1 } },
    )
    .toArray()

  for (const { sessionId } of held)
    await holdToProject({ ...owner, sessionId, projectId: project.projectId }, session)
}
