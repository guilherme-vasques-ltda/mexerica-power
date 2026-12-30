// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import type { AgentMessageMetadata } from '../../api/agent-types'

type GroupReplyFields = Pick<AgentMessageMetadata, 'groupRequestAgentIds' | 'groupResponseTo'>

export function groupReplyFields(m: Partial<AgentMessageMetadata>): GroupReplyFields {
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
