import { agentConversations, agentMessages } from '@/lib/agent/db/shared'

import type { AskChat } from './asker'

/** The chats a turn speaks in that did not open it: who writes there joins the turn. */
export async function spokenIn(ids: readonly string[], sessionId: string): Promise<AskChat[]> {
  return Promise.all(
    [...new Set(ids)].map(async (id) => {
      const [chat, newest] = await Promise.all([
        agentConversations().findOne({ sessionId: id }, { projection: { agentReadIndex: 1 } }),
        agentMessages().findOne(
          { sessionId: id },
          { projection: { index: 1 }, sort: { index: -1 } },
        ),
      ])

      return {
        id,
        from: (chat?.agentReadIndex?.[sessionId] ?? -1) + 1,
        began: (newest?.index ?? -1) + 1,
      }
    }),
  )
}
