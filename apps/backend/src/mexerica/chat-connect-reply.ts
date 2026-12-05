import { getConversationBySessionId, resolveInputRequest } from '@/lib/agent/db'
import { agentConversations } from '@/lib/agent/db/shared'

import type { PendingUserMessage } from '@/lib/agent/pending-message-types'
import type { UIMessage } from 'ai'

type Card = { id: string; mexericaConnect?: unknown; options?: string[] }

/**
 * The newest message the person sent, when it is nothing but one piece of text: what a card's option
 * is compared with, and all the bot then reads. A message with more parts (several texts, a file)
 * answers no Mexerica Plugins card, so the bot is never shown words other than the option checked.
 */
export function replyText(messages: readonly Pick<UIMessage, 'role' | 'parts'>[]): string {
  const parts = messages.findLast((each) => each.role === 'user')?.parts ?? []
  const [only] = parts

  return parts.length === 1 && only?.type === 'text' ? only.text : ''
}

/**
 * A steered text as the card's reply: only text alone, with no files sent beside it, from a queued
 * message that was that same text.
 */
export function steeredReply(
  message: PendingUserMessage,
  text: string,
  groupId: string,
): string | undefined {
  const sent = message.chat?.message

  return !groupId && sent && replyText([sent]) === text ? text : undefined
}

async function openCards(sessionId: string, userId: string): Promise<Card[]> {
  const conversation = await getConversationBySessionId(sessionId)

  return conversation?.userId === userId ? ((conversation.inputRequests ?? []) as Card[]) : []
}

/** A Mexerica Plugins card is answered by a reply only when it is exactly one of its options. */
const repliesTo = (card: Card, text: string | undefined) =>
  card.mexericaConnect === undefined || Boolean(text && card.options?.includes(text))

/**
 * A chat message that replies to a card takes it off the list, as the Nuphos reply does, except a
 * Mexerica Plugins card: only the server's checked answer closes it, or a reply that is exactly one
 * of its options, exactly and alone, from an app that draws it as a plain question. False when nothing was closed.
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
        $elemMatch: { id, mexericaConnect: { $exists: true }, options: text },
      },
    },
    { $pull: { inputRequests: { id } } },
  )

  return result.matchedCount > 0
}

/**
 * The reply a person's turn gives to the card it names, as `resolveByReply` takes it: a new turn, not
 * a resume, whose input is one message. A resume or a batch of messages replies with no words.
 */
export function resolveTurnReply(turn: {
  sessionId: string
  userId: string
  decisionReplyTo?: string
  resume?: unknown
  messages: readonly Pick<UIMessage, 'role' | 'parts'>[]
}): Promise<boolean> {
  if (!turn.decisionReplyTo) return Promise.resolve(false)
  const { messages } = turn
  const single =
    !turn.resume && messages.at(-1)?.role === 'user' && messages.at(-2)?.role !== 'user'

  return resolveByReply(
    turn.sessionId,
    turn.userId,
    turn.decisionReplyTo,
    single ? replyText(messages) : undefined,
  )
}

/**
 * The queued messages that may answer a card: a card's answer notice, or a reply typed in the chat to
 * a card still open that it can answer. A reply to a card gone from the list, or a Mexerica Plugins
 * card it does not answer with one of its options, is plain speech: it settles no question.
 */
export async function answeringMessages(
  userId: string,
  sessionId: string,
  list: (userId: string, sessionId: string) => Promise<PendingUserMessage[]>,
): Promise<PendingUserMessage[]> {
  const queued = await list(userId, sessionId)
  const isReply = (message: PendingUserMessage) =>
    !message.answers && message.chat?.decisionReplyTo !== undefined

  if (!queued.some(isReply)) return queued
  const cards = await openCards(sessionId, userId)

  return queued.filter((message) => {
    if (!isReply(message)) return true
    const card = cards.find((each) => each.id === message.chat!.decisionReplyTo)

    return card !== undefined && repliesTo(card, replyText([message.chat!.message]))
  })
}
