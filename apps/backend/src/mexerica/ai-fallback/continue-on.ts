import { randomUUID } from 'node:crypto'

import { startConversationTurn } from '@/lib/agent/conversation-turn'
import { systemSender } from '@/lib/agent/message-metadata'
import { logError } from '@/lib/observability'

import type { AgentConversation } from '@/lib/agent/db'

/** Queues the next turn behind the failed run, which still holds the session. */
export function continueOn(
  conversation: AgentConversation & { teamId: string },
  moved: AgentConversation,
): void {
  const { userId, teamId, sessionId } = conversation

  startConversationTurn(
    {
      userId,
      teamId,
      targetSessionId: sessionId,
      messageId: randomUUID(),
      locale: conversation.metadata?.locale ?? 'en-US',
    },
    moved,
    'The agent this conversation ran on stopped before finishing, so it moved to you. Check what was already done, then continue the task from where it stopped.',
    'agent.resource',
    systemSender('nuphos', 'Nuphos'),
  )
    .then(({ run }) => run)
    .catch((error: unknown) => {
      logError('agent.runtime_fallback.continue_failed', error, { session_id: sessionId })
    })
}
