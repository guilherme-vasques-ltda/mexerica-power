// What a person is told when a cloud computer is about to go, or when its files could not be kept: a
// message in the Task's conversation, a card in their Inbox, where it waits with the phone silenced
// or away, and a push. The card asks nothing of the Agent: the server carries out the answer.
import { agentConversations, appendConversationMessages } from '@/lib/agent/db'
import { closeInputRequestsWhere } from '@/lib/agent/db/closed-input-requests'
import { addInputRequest } from '@/lib/agent/db/pending-decision'
import { systemSender } from '@/lib/agent/message-metadata'
import { notifyNudge } from '@/lib/push/notify-entry'

import { accountLanguage, fillTemplate, pushTemplate } from '../push-copy'

import { ENDING_CARD, endingCardId, isEndingCard } from './ending-card'

import type { EndingKind } from './ending-card'

/** Title, body, what keeps the computer and what lets it go. */
const COPY: Record<EndingKind, [string, string, string, string]> = {
  left: [
    'cloudComputerEndingTitle',
    'cloudComputerEndingBody',
    'cloudComputerEndingKeep',
    'cloudComputerEndingDelete',
  ],
  idle: [
    'cloudComputerEndingTitle',
    'cloudComputerIdleBody',
    'cloudComputerEndingKeep',
    'cloudComputerEndingDelete',
  ],
  unkept: [
    'cloudFilesNotKeptTitle',
    'cloudFilesNotKeptBody',
    'cloudFilesNotKeptRetry',
    'cloudFilesNotKeptDelete',
  ],
}

export type EndingTask = {
  kind: EndingKind
  userId: string
  teamId: string
  sessionId: string
  /** Every Task whose files are there, so nobody lets go of one they were not told of. */
  names: string[]
  /** The same for every try of one notice, so a try cut short is not said twice. */
  key: string
  /** When the computer goes. */
  until: Date
  /** The provider may already have taken the disk: no time is promised. */
  late?: boolean
}

/** Throws unless the message and the card are kept; the push is only on top of them. */
export async function tellEnding(task: EndingTask): Promise<void> {
  const { kind, userId, teamId, sessionId, names, until, late } = task
  const id = endingCardId(kind, task.key)
  const [titled, said, keep, letGo] = COPY[kind]
  const language = await accountLanguage(userId)
  const title = pushTemplate(language, titled)
  const body = fillTemplate(pushTemplate(language, late ? 'cloudComputerLateBody' : said), {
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
    options: [pushTemplate(language, keep), pushTemplate(language, letGo)],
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
