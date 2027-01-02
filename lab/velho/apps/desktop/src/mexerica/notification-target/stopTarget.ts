// Original clean-room implementation for Mexerica (MEP-1572).
import { parseNotificationTarget } from '../../../shared/mexerica/notification-target.ts'

import type { NotificationTarget } from '../../../shared/mexerica/notification-target.ts'

type Part = { type: string; toolName?: string; state?: string; toolCallId?: string }
type Message = { id?: string; role: string; parts: readonly Part[] }

/**
 * What a stop notification points at, read from the transcript alone: the approval or question
 * the turn waits on, the reply that ended it, or what failed. Undefined when the transcript has
 * no id to point at, so the click opens the conversation as it always did.
 */
export function notificationTargetOf(
  outcome: 'finished' | 'failed' | 'ended-while-closed',
  messages: readonly Message[],
): NotificationTarget | undefined {
  const message = messages.findLast((m) => m.role === 'assistant')

  if (!message) return undefined
  const messageId = message.id
  const tools = message.parts.filter(
    (part): part is Part & { toolCallId: string } =>
      part.type === 'tool' && typeof part.toolCallId === 'string',
  )

  if (outcome === 'failed') {
    const failed = tools.at(-1)?.state === 'output-error' ? tools.at(-1) : undefined

    const ids = failed ? { toolCallId: failed.toolCallId } : { messageId }

    return Object.values(ids).some(Boolean)
      ? parseNotificationTarget({ kind: 'failure', ...ids })
      : undefined
  }
  for (const part of tools.toReversed()) {
    if (part.state === 'approval-requested')
      return parseNotificationTarget({ kind: 'approval', toolCallId: part.toolCallId, messageId })
    if (part.toolName === 'request_user_decision' && part.state === 'input-available')
      return parseNotificationTarget({ kind: 'question', toolCallId: part.toolCallId, messageId })
  }

  return parseNotificationTarget({ kind: 'reply', messageId })
}
