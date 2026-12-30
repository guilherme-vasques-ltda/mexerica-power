// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { mexericaGroupRepliesEnabled } from '@/config/mexerica-group-replies'
import { botContextOnly } from '@/mexerica/channel-mentions'

import type { AgentConversation } from '@/lib/agent/db/shared'
import type { MessageMetadata } from '@/lib/agent/message-metadata'

type GroupReplyFields = Pick<MessageMetadata, 'groupRequestAgentIds' | 'groupResponseTo'>

/** The same explicit selection the router uses, after resolving any reply recipient. */
export function groupRequestFields(channel: AgentConversation, metadata: MessageMetadata) {
  if (
    !metadata.botMentions ||
    metadata.source !== 'nuphos' ||
    metadata.sender.type !== 'user' ||
    !tracksGroupReplies(channel)
  )
    return {}

  const ids = [...new Set(channel.agentSessionIds)].filter((id) => !botContextOnly(metadata, id))

  return ids.length > 1 ? { groupRequestAgentIds: ids } : {}
}

export function tracksGroupReplies(channel: AgentConversation) {
  return (
    channel.kind === 'channel' &&
    (channel.group || (channel.agentSessionIds?.length ?? 0) > 1) &&
    !channel.external &&
    !channel.externalBotDirectLink &&
    mexericaGroupRepliesEnabled()
  )
}

export function keptGroupReplyFields(m: Partial<MessageMetadata>): GroupReplyFields {
  if (m.source === 'nuphos' && m.sender?.type === 'user' && Array.isArray(m.groupRequestAgentIds)) {
    const ids = [...new Set(m.groupRequestAgentIds.filter((id) => typeof id === 'string' && id))]

    if (ids.length > 1) return { groupRequestAgentIds: ids }
  }

  return m.source === 'agent.thread' &&
    m.sender?.type === 'agent' &&
    typeof m.groupResponseTo === 'string' &&
    m.groupResponseTo
    ? { groupResponseTo: m.groupResponseTo }
    : {}
}

export function visibleGroupReplyMetadata(metadata: MessageMetadata) {
  if (!(metadata.groupRequestAgentIds || metadata.groupResponseTo) || mexericaGroupRepliesEnabled())
    return metadata

  const { groupRequestAgentIds: _agentIds, groupResponseTo: _responseTo, ...visible } = metadata

  return visible
}
