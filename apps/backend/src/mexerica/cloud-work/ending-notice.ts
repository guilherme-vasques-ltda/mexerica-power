// What a person is told when the files of a cloud computer could not be kept: a
// message in the Task's conversation, a card in their Inbox, where it waits with the phone silenced
// or away, and a push. The card asks nothing of the Agent: the server carries out the answer.
import { agentConversations, appendConversationMessages } from '@/lib/agent/db'
import { closeInputRequestsWhere } from '@/lib/agent/db/closed-input-requests'
import { addInputRequest } from '@/lib/agent/db/pending-decision'
import { systemSender } from '@/lib/agent/message-metadata'
import { notifyNudge } from '@/lib/push/notify-entry'

import { accountLanguage, fillTemplate, pushTemplate } from '../push-copy'

import { ENDING_CARD, endingCardId, isEndingCard } from './ending-card'

export type EndingTask = {
  userId: string
  teamId: string
  sessionId: string
  /** Every Task whose files are there, so nobody lets go of one they were not told of. */
  names: string[]
  /** The same for every try of one notice, so a try cut short is not said twice. */
  key: string
}

/** Throws unless the message and the card are kept; the push is only on top of them. */
export async function tellEnding(task: EndingTask): Promise<void> {
  const { userId, teamId, sessionId, names } = task
  const id = endingCardId(task.key)
  const language = await accountLanguage(userId)
  const title = pushTemplate(language, 'cloudFilesNotKeptTitle')
  const body = fillTemplate(pushTemplate(language, 'cloudFilesNotKeptBody'), {
    name: new Intl.ListFormat(language).format(names),
  })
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
      pushTemplate(language, 'cloudFilesNotKeptRetry'),
      pushTemplate(language, 'cloudFilesNotKeptDelete'),
    ],
    askedAt: new Date(),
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
