// What a person is told a day before the cloud computer of a deleted Agent goes: a message in the
// Task's conversation, a card in their Inbox, where it waits with the phone silenced or away, and a
// push. The card asks nothing of the Agent: the server itself carries out the answer.
import { agentConversations, appendConversationMessages } from '@/lib/agent/db'
import { setConversationArchived } from '@/lib/agent/db/archive'
import { closeInputRequestsWhere } from '@/lib/agent/db/closed-input-requests'
import { addInputRequest, resolveInputRequestRecord } from '@/lib/agent/db/pending-decision'
import { systemSender } from '@/lib/agent/message-metadata'
import { AppError } from '@/lib/errors'
import { notifyNudge } from '@/lib/push/notify-entry'

import { accountLanguage, fillTemplate, pushTemplate } from '../push-copy'

import { ENDING_CARD, isEndingCard } from './ending-card'

import type { AgentConversation } from '@/lib/agent/db'
import type { InputRequest } from '@/lib/agent/db/pending-decision'
import type { DecisionAnswer } from '@/lib/agent/decision-answer'

export type EndingTask = {
  userId: string
  teamId: string
  sessionId: string
  name: string
  /** The same for every try of one notice, so a try cut short is not said twice. */
  key: string
  /** When the computer goes. */
  until: Date
}

/** Throws unless the message and the card are kept; the push is only on top of them. */
export async function tellEnding(task: EndingTask): Promise<void> {
  const { userId, teamId, sessionId, name, until } = task
  const id = `${ENDING_CARD}${task.key}`
  const language = await accountLanguage(userId)
  const title = pushTemplate(language, 'cloudComputerEndingTitle')
  const body = fillTemplate(pushTemplate(language, 'cloudComputerEndingBody'), { name })
  const conversation = await agentConversations().findOne({ sessionId, teamId })
  const owner = conversation?.userId
  const message = {
    id,
    role: 'user' as const,
    parts: [{ type: 'text' as const, text: body }],
    metadata: systemSender('nuphos', 'Nuphos'),
  }

  if (
    !owner ||
    !(await appendConversationMessages({ sessionId, userId: owner, teamId, messages: [message] }))
  )
    throw new Error('The notice could not be kept in the conversation')
  await closeEndingCards(sessionId)
  await addInputRequest(sessionId, owner, {
    id,
    category: 'risk_tradeoff',
    question: title,
    body,
    options: [
      pushTemplate(language, 'cloudComputerEndingKeep'),
      pushTemplate(language, 'cloudComputerEndingDelete'),
    ],
    askedAt: new Date(),
    expiresAt: until,
  })
  if (!(await agentConversations().findOne({ sessionId, 'inputRequests.id': id })))
    throw new Error('The notice could not be kept in the Inbox')
  notifyNudge([userId], { kind: 'routine', sessionId, teamId, title, body })
}

/** The computer stays, or there is a newer card. */
export const closeEndingCards = (sessionId: string) =>
  closeInputRequestsWhere(
    { sessionId, 'inputRequests.id': { $regex: `^${ENDING_CARD}` } },
    isEndingCard,
    'withdrawn',
  )

/**
 * Carries the answer out. Only the second option, or setting the card aside, lets the computer go:
 * anything else the person says keeps it, by bringing the Task back.
 */
export async function answerEnding(
  { sessionId, userId }: Pick<AgentConversation, 'sessionId' | 'userId'>,
  request: InputRequest,
  answer: DecisionAnswer | 'dismissed',
  actorId: string,
): Promise<void> {
  if (actorId !== userId)
    throw new AppError(403, 'forbidden', 'Only the owner can decide about this computer')
  const letGo =
    answer === 'dismissed' ||
    (!answer.text?.trim() &&
      answer.choices?.length === 1 &&
      answer.choices[0] === request.options?.[1])

  // Brought back before the card closes: cut short in between, it is asked again, never lost.
  if (!letGo) await setConversationArchived(sessionId, false, { source: 'user', userId: actorId })
  const closed = await resolveInputRequestRecord(sessionId, userId, request.id)

  if (!closed)
    throw new AppError(409, 'decision_already_answered', 'This question is no longer open')
}
