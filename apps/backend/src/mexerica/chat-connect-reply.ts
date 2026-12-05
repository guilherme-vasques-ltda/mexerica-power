import { getConversationBySessionId, resolveInputRequest } from '@/lib/agent/db'

import type { UIMessage } from 'ai'

/** The words of the newest message the person sent, as a card's option would read. */
export function replyText(messages: readonly Pick<UIMessage, 'role' | 'parts'>[]): string {
  const message = messages.findLast((each) => each.role === 'user')

  return (message?.parts ?? [])
    .map((part) => (part.type === 'text' ? part.text : ''))
    .join('')
    .trim()
}

/**
 * A chat message that replies to a card takes it off the list, as the Nuphos reply does, except a
 * Mexerica Plugins card: only the server's checked answer closes it, or a reply that is exactly one
 * of its options, from an app that draws it as a plain question. False when nothing was closed.
 */
export async function resolveByReply(
  sessionId: string,
  userId: string,
  id: string,
  text?: string,
): Promise<boolean> {
  const conversation = await getConversationBySessionId(sessionId)
  const request =
    conversation?.userId === userId
      ? (conversation.inputRequests?.find((entry) => entry.id === id) as
          { mexericaConnect?: unknown; options?: string[] } | undefined)
      : undefined
  const said = text?.trim()

  if (request?.mexericaConnect !== undefined && !(said && request.options?.includes(said)))
    return false

  return resolveInputRequest(sessionId, userId, id)
}

/** The reply a person's turn gives to the card it names, as `resolveByReply` takes it. */
export function resolveTurnReply(turn: {
  sessionId: string
  userId: string
  decisionReplyTo?: string
  messages: readonly Pick<UIMessage, 'role' | 'parts'>[]
}): Promise<boolean> {
  return turn.decisionReplyTo
    ? resolveByReply(turn.sessionId, turn.userId, turn.decisionReplyTo, replyText(turn.messages))
    : Promise.resolve(false)
}
