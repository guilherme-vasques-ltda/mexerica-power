import { isChannel } from '@/lib/agent/db/channels'
import { AppError } from '@/lib/errors'

import type { AgentConversation } from '@/lib/agent/db/shared'

export function channelOrNotFound(conversation: AgentConversation | null): AgentConversation {
  if (!conversation || !isChannel(conversation))
    throw new AppError(404, 'not_found', 'Channel not found')

  return conversation
}
