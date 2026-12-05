import { getConversationBySessionId, resolveInputRequest } from '@/lib/agent/db'
import { agentConversations } from '@/lib/agent/db/shared'

import type { PendingUserMessage } from '@/lib/agent/pending-message-types'
import type { UIMessage } from 'ai'

type Card = { id: string; mexericaConnect?: unknown; options?: string[] }

/** The words of the newest message the person sent, as a card's option would read. */
export function replyText(messages: readonly Pick<UIMessage, 'role' | 'parts'>[]): string {
  const message = messages.findLast((each) => each.role === 'user')

  return (message?.parts ?? [])
    .map((part) => (part.type === 'text' ? part.text : ''))
    .join('')
    .trim()
}

async function openCards(sessionId: string, userId: string): Promise<Card[]> {
  const conversation = await getConversationBySessionId(sessionId)

  return conversation?.userId === userId ? ((conversation.inputRequests ?? []) as Card[]) : []
}

/** A Mexerica Plugins card is answered by a reply only when it is exactly one of its options. */
const repliesTo = (card: Card, text: string | undefined) =>
  card.mexericaConnect === undefined || Boolean(text?.trim() && card.options?.includes(text.trim()))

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
  const card = (await openCards(sessionId, userId)).find((each) => each.id === id)

  if (!card || !repliesTo(card, text)) return false
  if (card.mexericaConnect === undefined) return resolveInputRequest(sessionId, userId, id)
  const result = await agentConversations().updateOne(
    {
      sessionId,
      userId,
      inputRequests: {
        $elemMatch: { id, mexericaConnect: { $exists: true }, options: text?.trim() },
      },
    },
    { $pull: { inputRequests: { id } } },
  )

  return result.matchedCount > 0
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

/**
 * The queued answers without a typed reply to a Mexerica Plugins card that is not one of its
 * options: that message is plain speech, so the card stays open and is never listed as answered.
 */
export async function withoutFreeConnectReplies(
  userId: string,
  sessionId: string,
  answers: Map<string, PendingUserMessage>,
): Promise<Map<string, PendingUserMessage>> {
  const replies = [...answers].filter(([id, message]) => message.chat?.decisionReplyTo === id)

  if (replies.length === 0) return answers
  const cards = await openCards(sessionId, userId)
  const kept = new Map(answers)

  for (const [id, message] of replies) {
    const card = cards.find((each) => each.id === id)

    if (card && !repliesTo(card, replyText([message.chat!.message]))) kept.delete(id)
  }

  return kept
}
