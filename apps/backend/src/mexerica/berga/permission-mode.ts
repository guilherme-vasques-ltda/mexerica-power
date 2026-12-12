import { agentConversations } from '@/lib/agent/db/shared'

import { isBergaStep } from './step-key'

// A specialist may run in Full Access. A Task coordinated by BERGA and its children never do.
// Check only on an inherited positive decision. A moved or missing link is not a grant.
export async function mayInheritFullAccess(sessionId: string, userId: string, source: string) {
  const seen = new Set<string>()
  let current = sessionId

  while (current !== source) {
    if (seen.has(current)) return false
    seen.add(current)
    const task = await agentConversations().findOne(
      { sessionId: current, userId },
      { projection: { parentSessionId: 1, 'delegation.requestId': 1 } },
    )

    if (!task?.parentSessionId || isBergaStep(task.delegation?.requestId)) return false
    current = task.parentSessionId
  }

  return true
}
