// An MCP prompt that will not run has no record but its conversation's: its caller reads the latest
// reply with nuphos_check, so it is kept there with a failed turn that says why.
import { agentMessages, appendConversationMessages } from '@/lib/agent/db'
import { turnInterruptedPart } from '@/lib/claude-code-preview/preview-transcript'
import { logError } from '@/lib/observability'

import type { PendingUserMessage } from '@/lib/agent/pending-message-types'

/** Whether a reply, a failed one included, already follows the stored prompt. */
async function replied(sessionId: string, userId: string, messageId: string): Promise<boolean> {
  const at = { sessionId, userId }
  const stored = await agentMessages().findOne({ ...at, messageId }, { projection: { index: 1 } })

  return (
    stored !== null &&
    (await agentMessages().findOne(
      { ...at, role: 'assistant', index: { $gt: stored.index } },
      { projection: { _id: 1 } },
    )) !== null
  )
}

/** `reason` completes "This request ...", as reportUndelivered says it to other senders. */
export async function keepUnrunAsk(
  data: { userId: string; teamId?: string; targetSessionId: string },
  message: PendingUserMessage,
  reason: string,
): Promise<void> {
  const { userId, teamId, targetSessionId: sessionId } = data

  if (!teamId) return
  try {
    if (await replied(sessionId, userId, message.id)) return
    // An append skips a prompt already stored, and then adds only the failed turn.
    await appendConversationMessages({
      sessionId,
      userId,
      teamId,
      messages: [
        {
          id: message.id,
          role: 'user',
          parts: [{ type: 'text', text: message.renderedText }],
          ...(message.metadata ? { metadata: message.metadata } : {}),
        },
        {
          id: `${message.id}-unrun`,
          role: 'assistant',
          parts: [
            turnInterruptedPart(`${message.id}:interrupted`, {
              reason: 'error',
              message: `This request ${reason}`,
            }),
          ],
        },
      ],
    })
  } catch (error) {
    logError('agent.chat.undelivered_store_failed', error, {
      session_id: sessionId,
      message_id: message.id,
    })
  }
}
