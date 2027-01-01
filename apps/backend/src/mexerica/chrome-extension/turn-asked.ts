// Whose the running turn is, for what must not pass from one person to the next (MEP-3002).
import { agentConversations } from '@/lib/agent/db/shared'

import { agentWrote } from './agent-wrote'
import { askIsOwners } from './asker'

/**
 * The turn on record, also while another server takes it over, and whether it is known to be this
 * person's alone. Unlike `askedByOwner`, a turn nobody recorded is not.
 */
export async function turnAsked({
  userId,
  conversationOwnerUserId,
  sessionId,
}: {
  userId: string
  conversationOwnerUserId?: string
  sessionId: string
}): Promise<{ key: string | null; alone: boolean }> {
  const conversation = await agentConversations().findOne(
    { sessionId },
    {
      projection: {
        userId: 1,
        mexericaChromeAsks: 1,
        'claudeCodePreviewContext.activeTurnKey': 1,
        'claudeCodePreviewContext.handedOffTurnKey': 1,
      },
    },
  )
  const context = conversation?.claudeCodePreviewContext
  const key = context?.activeTurnKey ?? context?.handedOffTurnKey ?? null
  const ask =
    key === null
      ? undefined
      : conversation?.mexericaChromeAsks?.findLast(({ turnKey }) => turnKey === key)
  const own = (conversationOwnerUserId ?? conversation?.userId) === userId

  const alone =
    own &&
    ask !== undefined &&
    (await askIsOwners(ask, userId, sessionId)) &&
    !(await agentWrote(ask, sessionId))

  return { key, alone }
}
