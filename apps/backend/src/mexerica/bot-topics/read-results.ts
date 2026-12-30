import { agentConversations, agentMessages } from '@/lib/agent/db/shared'
import { redactSecrets } from '@/lib/secrets/scan'
import { externalLinks, internal } from '@/mexerica/internal-audience'

import { checkedRelayText } from './relay'
import { privateRelayTopic, relayRoom, relayText } from './relay-authorization'

import type { AgentConversation, AgentMessage } from '@/lib/agent/db/shared'

function resultSource(row: AgentMessage): string | undefined {
  const { metadata } = row
  const from = metadata?.sourceSessionId

  if (
    from &&
    metadata.version === 1 &&
    metadata.sender.id === from &&
    !metadata.sender.onBehalfOf &&
    !metadata.sender.removed &&
    Number.isFinite(Date.parse(metadata.sentAt))
  )
    return from
}

/** Reads only the requested relay posts, without opening the topics' transcripts. */
export async function readTopicResults(
  root: AgentConversation & { teamId: string },
  channelId: string,
  messageIds: string[],
) {
  const room = await relayRoom(root, false)

  if (room?.sessionId !== channelId) return null
  const { userId, teamId } = root
  const posted = await agentMessages()
    .find({
      sessionId: channelId,
      userId,
      messageId: { $in: messageIds },
      role: 'user',
      moderationRemovedAt: { $exists: false },
      turnKind: { $exists: false },
      'metadata.source': 'agent.thread',
      'metadata.sender.type': 'agent',
      'metadata.botTopicRelay.kind': 'result',
    })
    .toArray()
  const sources = [...new Set(posted.flatMap((row) => resultSource(row) ?? []))]
  const [topics, links] = await Promise.all([
    agentConversations()
      .find({
        sessionId: { $in: sources },
        botTopicOf: root.sessionId,
        userId,
        teamId,
        generalAccess: 'none',
        kind: { $exists: false },
        archivedAt: { $exists: false },
      })
      .toArray(),
    externalLinks([root.sessionId, channelId, ...sources]),
  ])

  if (!internal(room, teamId, links) || !internal(root, teamId, links)) return null
  const byTopic = new Map(
    topics
      .filter((topic) => privateRelayTopic(topic, teamId, links))
      .map((topic) => [topic.sessionId, topic]),
  )
  const byMessage = new Map(posted.map((row) => [row.messageId, row]))
  const results = await Promise.all(
    [...new Set(messageIds)].map(async (messageId) => {
      const row = byMessage.get(messageId)
      const topic = row && byTopic.get(resultSource(row) ?? '')
      const text = row && topic && relayText(row)

      if (!topic || !text) return
      const title = topic.title.trim().replace(/\s+/gu, ' ').slice(0, 120)
      const [checked, safeTitle] = await Promise.all([
        checkedRelayText(text).catch(() => undefined),
        redactSecrets(title),
      ])

      if (checked === text) return { messageId, title: safeTitle.matches.length ? '' : title, text }
    }),
  )

  return results.flatMap((result) => result ?? [])
}
