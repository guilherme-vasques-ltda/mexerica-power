// A channel wakes a Bot asynchronously. Keep the sending app's display capabilities on the
// same post as the existing pause flag, across restarts and queued turns.
import { isBotChat } from '@/lib/agent/db/archive'
import { agentConversations, agentMessages } from '@/lib/agent/db/shared'
import { logError } from '@/lib/observability'

import { normalizeClientChartTypes } from './chart-capabilities'
import { normalizeClientUiCatalog } from './ui-catalog-capabilities'

import type { AgentConversation } from '@/lib/agent/db'

export function chatClient(raw: unknown) {
  const fields = raw as { turnPause?: unknown; chartTypes?: unknown; uiCatalog?: unknown } | null
  const chartTypes = normalizeClientChartTypes(fields?.chartTypes)
  const uiCatalog = normalizeClientUiCatalog(fields?.uiCatalog)

  return {
    ...(fields?.turnPause === true ? { turnPauseClient: true } : {}),
    ...(chartTypes ? { chartTypes } : {}),
    ...(uiCatalog ? { uiCatalog } : {}),
  }
}

export type ChatClient = ReturnType<typeof chatClient>

export async function stampChatClient(
  channel: AgentConversation,
  post: { id: string; signedIn?: boolean; chatClient?: ChatClient },
): Promise<void> {
  if (!post.signedIn || !post.chatClient) return
  const { turnPauseClient, ...visuals } = post.chatClient
  const stamp = {
    ...(turnPauseClient ? { turnPauseClient } : {}),
    ...(isBotChat(channel) && !channel.external ? visuals : {}),
  }

  if (!Object.keys(stamp).length) return
  await agentMessages()
    .updateOne(
      { sessionId: channel.sessionId, userId: channel.userId, messageId: post.id },
      { $set: stamp },
    )
    .catch((error: unknown) => {
      logError('agent.turn_pause.stamp_failed', error, { session_id: channel.sessionId })
    })
}

/** Groups may pause, but only a single Bot's chat reads cards from its turns. */
export async function latestChatClient(channelIds: readonly string[] = []): Promise<ChatClient> {
  const [channelId, ...others] = channelIds

  if (!channelId || others.length > 0) return {}
  try {
    const channel = await agentConversations().findOne(
      { sessionId: channelId, kind: 'channel', external: { $exists: false } },
      { projection: { userId: 1, kind: 1, group: 1, agentSessionIds: 1, participantIds: 1 } },
    )

    if (!channel) return {}
    const last = await agentMessages().findOne<ChatClient>(
      { sessionId: channelId, userId: channel.userId, 'metadata.sender.type': 'user' },
      { sort: { index: -1 }, projection: { turnPauseClient: 1, chartTypes: 1, uiCatalog: 1 } },
    )

    return chatClient({
      turnPause: last?.turnPauseClient,
      ...(isBotChat(channel) ? { chartTypes: last?.chartTypes, uiCatalog: last?.uiCatalog } : {}),
    })
  } catch (error) {
    logError('agent.turn_pause.chat_lookup_failed', error, { session_id: channelId })

    return {}
  }
}
