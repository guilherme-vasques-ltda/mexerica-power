import { readChannelMessages } from '@/lib/agent/db/channels'

import { hasChannelWake, wakePageStart } from './channel-discussion'

import type { AgentConversation } from '@/lib/agent/db/shared'

/** Start from the current request if an older unread page has only suppressed handoffs. */
export async function unreadChannelWakePosts(
  channel: AgentConversation,
  agentSessionId: string,
  ownerId: string,
) {
  const page = await readChannelMessages(channel, agentSessionId, ownerId, true)
  const from =
    page.more && !hasChannelWake(channel, page.messages)
      ? wakePageStart(channel, page.upTo)
      : undefined

  if (from === undefined) return page

  return readChannelMessages(
    { ...channel, agentReadIndex: { ...channel.agentReadIndex, [agentSessionId]: from } },
    agentSessionId,
    ownerId,
    true,
  )
}
