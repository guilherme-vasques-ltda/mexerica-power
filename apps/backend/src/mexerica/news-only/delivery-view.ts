// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { ACCESS_PROJECTION, readsConversation } from '@/lib/agent/db/access'
import { agentConversations } from '@/lib/agent/db/shared'
import { tokenTeamScope } from '@/lib/identity/token-team-scope'

import type { AgentTrigger } from '@/lib/agent/trigger-db'

/** Resolve titles with current read access, after the automation list established team access. */
export async function readableNewsDestinations(
  triggers: readonly AgentTrigger[],
  viewerId: string,
  teamId?: string,
) {
  const result = new Map<string, string>()

  if (!teamId || tokenTeamScope()) return result
  const ids = new Set<string>()

  for (const trigger of triggers) {
    if (trigger.userId !== viewerId || trigger.teamId !== teamId) continue
    for (const run of trigger.newsRuns ?? []) {
      if (run.receiptChannelId) ids.add(run.receiptChannelId)
    }
  }
  if (!ids.size) return result
  const destinations = await agentConversations()
    .find(
      {
        teamId,
        sessionId: { $in: [...ids] },
        kind: 'channel',
        archivedAt: { $exists: false },
        external: { $exists: false },
      },
      { projection: { ...ACCESS_PROJECTION, title: 1 } },
    )
    .toArray()

  for (const destination of destinations) {
    if (readsConversation(destination, viewerId) && destination.title)
      result.set(destination.sessionId, destination.title)
  }

  return result
}
