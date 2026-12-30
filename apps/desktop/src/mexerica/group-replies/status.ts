// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { parseMessageMetadata } from '../../components/agent/panel/messageMetadata'

import type { AgentPersistedMessage, ChannelAgent } from '../../api'

export type GroupReplyStatus = { agentId: string; name: string; responseId?: string }

/** Only the active conversation's loaded posts. A gap in history supplies no evidence. */
export function groupReplyStatuses(messages: AgentPersistedMessage[], agents: ChannelAgent[]) {
  const members = new Map<string, string>()
  const titles = new Map<string, number>()
  const labels = new Map<string, number>()

  for (const { title } of agents) titles.set(title.trim(), (titles.get(title.trim()) ?? 0) + 1)
  for (const agent of agents) {
    const title = agent.title.trim()
    const owner = agent.ownerName?.trim()
    const sharedTitle = titles.get(title) !== 1

    if (!title || (sharedTitle && !owner)) continue
    const label = sharedTitle ? `${title} (${owner})` : title

    members.set(agent.sessionId, label)
    labels.set(label, (labels.get(label) ?? 0) + 1)
  }
  const requests = new Map<string, GroupReplyStatus[]>()

  for (const post of messages) {
    if (!post.metadata?.groupRequestAgentIds && !post.metadata?.groupResponseTo) continue
    const metadata = parseMessageMetadata(post.metadata)

    if (metadata?.groupRequestAgentIds) {
      const recipients = metadata.groupRequestAgentIds.flatMap((agentId) => {
        const name = members.get(agentId)

        return name && labels.get(name) === 1 ? [{ agentId, name }] : []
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
