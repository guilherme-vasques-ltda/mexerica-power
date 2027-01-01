import { getConversationBySessionId, resolveInputRequest } from '@/lib/agent/db'
import { closeInputRequest } from '@/lib/agent/db/closed-input-requests'
import { markCarried } from '@/lib/agent/retract-marks'
import { logEvent } from '@/lib/observability'
import { isEndingCard } from '@/mexerica/cloud-work/ending-card'
import { releaseSettingsCard } from '@/mexerica/chat-settings/release'

import type { PendingUserMessage } from '@/lib/agent/pending-message-types'
import type { UIMessage } from 'ai'

type Card = {
  id: string
  mexericaConnect?: unknown
  mexericaSettings?: unknown
  options?: string[]
}

/** A Mexerica Plugins card or a settings authorization card: only its own answer closes it. */
const guarded = (card: Card) =>
  card.mexericaConnect !== undefined || card.mexericaSettings !== undefined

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

  return conversation?.userId === userId ? (conversation.inputRequests ?? []) : []
}

/** A Mexerica Plugins card is answered by a reply only when it is exactly one of its options. */
const repliesTo = (card: Card, text: string | undefined) =>
  !guarded(card) || Boolean(text && card.options?.includes(text))

/**
 * A chat message that replies to a card takes it off the list, as the Nuphos reply does, except a
 * Mexerica Plugins card: only the server's checked answer closes it, or a reply that is exactly one
 * of its options, exactly and alone, from an app that draws it as a plain question. `only` limits it
 * to one kind of card. False when nothing was closed.
 */
export async function resolveByReply(
  sessionId: string,
  userId: string,
  id: string,
  text?: string,
  only?: 'plain' | 'connect',
): Promise<boolean> {
  const card = (await openCards(sessionId, userId)).find((each) => each.id === id)

  if (!card || isEndingCard(card) || !repliesTo(card, text)) return false
  if (only && only !== (guarded(card) ? 'connect' : 'plain')) return false
  if (!guarded(card)) return resolveInputRequest(sessionId, userId, id)
  if (!(await releaseSettingsCard(card))) return false

  return closeInputRequest(
    {
      sessionId,
      userId,
      'inputRequests.id': id,
      inputRequests: {
        $elemMatch: {
          id,
          options: text,
          $or: [{ mexericaConnect: { $exists: true } }, { mexericaSettings: { $exists: true } }],
        },
      },
    },
    id,
    'answered',
    undefined,
    undefined,
    { resolution: { source: 'mexerica', kind: 'answered' } },
  )
}

type TurnReply = {
  sessionId: string
  userId: string
  humanTurn?: boolean
  decisionReplyTo?: string
  resume?: unknown
  messages: readonly Pick<UIMessage, 'id' | 'role' | 'parts'>[]
}

/**
 * The reply a person's turn gives to the card it names, as `resolveByReply` takes it: a new turn, not
 * a resume, whose input is one message. A resume or a batch of messages replies with no words.
 * Before the queue is taken (`drained` absent) only a plain card closes, as in Nuphos; a Mexerica
 * Plugins card waits for the queue, and closes only when no queued message joins the turn.
 */
export function resolveTurnReply(
  turn: TurnReply,
  drained?: readonly Pick<PendingUserMessage, 'id'>[],
): Promise<boolean> {
  if (!turn.humanTurn || !turn.decisionReplyTo) return Promise.resolve(false)
  const { messages } = turn
  const carried = drained?.filter((entry) => !messages.some((m) => m.id === entry.id)) ?? []
  const single =
    !turn.resume &&
    carried.length === 0 &&
    messages.at(-1)?.role === 'user' &&
    messages.at(-2)?.role !== 'user'

  // After the queue is taken, a turn that cannot answer reads nothing: no failure may lose what it took.
  if (drained && !single) return Promise.resolve(false)

  return resolveByReply(
    turn.sessionId,
    turn.userId,
    turn.decisionReplyTo,
    single ? replyText(messages) : undefined,
    drained ? 'connect' : 'plain',
  )
}

/**
 * `markCarried` for a turn, then its reply to a Mexerica Plugins card, once the queue is taken. A
 * reply that cannot be recorded leaves the card open and never fails the turn that took the queue.
 */
export function takenWithReply(turnKey: string, turn: TurnReply) {
  const mark = markCarried(turnKey)

  return async (drained: PendingUserMessage[]) => {
    await mark(drained)
    await resolveTurnReply(turn, drained).catch((error: unknown) => {
      logEvent('warn', 'mexerica.chat_connect.reply_failed', {
        session_id: turn.sessionId,
        error_message: error instanceof Error ? error.message : String(error),
      })
    })

    return drained
  }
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
    const chat = message.chat

    if (!chat) return false
    const card = cards.find((each) => each.id === chat.decisionReplyTo)

    return card !== undefined && repliesTo(card, replyText([chat.message]))
  })
}
