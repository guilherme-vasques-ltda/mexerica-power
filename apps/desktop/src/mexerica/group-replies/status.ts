// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { parseMessageMetadata } from '../../components/agent/panel/messageMetadata'

import type { AgentPersistedMessage, ChannelAgent } from '../../api'

export type GroupReplyStatus = { agentId: string; name: string; responseId?: string }

/** Only the active conversation's loaded posts. A gap in history supplies no evidence. */
export function groupReplyStatuses(messages: AgentPersistedMessage[], agents: ChannelAgent[]) {
  const members = new Map(agents.map((agent) => [agent.sessionId, agent]))
  const titles = new Map<string, number>()

  for (const { title } of agents) titles.set(title, (titles.get(title) ?? 0) + 1)
  const requests = new Map<string, GroupReplyStatus[]>()

  for (const post of messages) {
    if (!post.metadata?.groupRequestAgentIds && !post.metadata?.groupResponseTo) continue
    const metadata = parseMessageMetadata(post.metadata)

    if (metadata?.groupRequestAgentIds) {
      const recipients = metadata.groupRequestAgentIds.flatMap((agentId) => {
        const agent = members.get(agentId)

        if (!agent?.title) return []
        const showOwner = (titles.get(agent.title) ?? 0) > 1 && agent.ownerName
        const name = showOwner ? `${agent.title} (${agent.ownerName})` : agent.title

        return [{ agentId, name }]
      })

      if (recipients.length) requests.set(post.id, recipients)
    }

    if (metadata?.groupResponseTo) {
      const recipient = requests
        .get(metadata.groupResponseTo)
        ?.find((r) => r.agentId === metadata.sender.id)

      if (recipient && !recipient.responseId && post.parts.length) recipient.responseId = post.id
    }
  }

  return requests
}
