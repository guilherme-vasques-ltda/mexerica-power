import { closeInputRequestsWhere } from '@/lib/agent/db/closed-input-requests'
import { openInputRequests } from '@/lib/agent/db/pending-decision'
import { queuedAnswers } from '@/lib/agent/pending-queue'
import { isSensitiveSecretRequest } from '@/mexerica/slack-decision-format'

import { topicDecisionCategories } from './contract'

import type { AgentConversation } from '@/lib/agent/db/shared'
import type { InputRequest } from '@/lib/agent/db/pending-decision'
import type { DecisionQuestion } from '@/lib/agent/tools-skilled/types'
import type { Filter } from 'mongodb'

type TopicDecisionCategory = (typeof topicDecisionCategories)[number]

const privateFields = [
  'secretName',
  'fields',
  'site',
  'secretDestination',
  'planId',
  'channelId',
  'providers',
  'credentials',
  'desktop',
  'takenOverAt',
  'slackMessages',
  'slackPublishPending',
  'mexericaConnect',
  'mexericaSettings',
  'cloudKeys',
] as const

type TopicDecision = InputRequest & { category: TopicDecisionCategory }
type TopicRequests = Pick<AgentConversation, 'sessionId' | 'userId' | 'inputRequests'>

function ordinary(request: InputRequest): request is TopicDecision {
  return (
    topicDecisionCategories.some((category) => category === request.category) &&
    !isSensitiveSecretRequest(request) &&
    privateFields.every((field) => !(field in request))
  )
}

export function openTopicDecisionFilter(now = new Date()): Filter<InputRequest> {
  return {
    category: { $in: [...topicDecisionCategories] },
    ...Object.fromEntries(privateFields.map((field) => [field, { $exists: false }])),
    $and: ['expiresAt', 'snoozedUntil'].map((field) => ({
      $or: [
        { [field]: { $exists: false } },
        { [field]: { [field === 'expiresAt' ? '$gt' : '$lte']: now } },
      ],
    })),
  }
}

async function pendingTopicDecisions(topic: TopicRequests): Promise<TopicDecision[]> {
  const now = Date.now()
  const requests = openInputRequests(topic)
    .filter(ordinary)
    .filter(
      (request) =>
        (!request.expiresAt || new Date(request.expiresAt).getTime() > now) &&
        (!request.snoozedUntil || new Date(request.snoozedUntil).getTime() <= now),
    )

  if (requests.length === 0) return []
  const answering = await queuedAnswers(topic.userId, topic.sessionId)

  return requests.filter(({ id }) => !answering.has(id))
}

function projectQuestion({ question, options, multiSelect }: DecisionQuestion): DecisionQuestion {
  return {
    question,
    ...(options ? { options } : {}),
    ...(multiSelect !== undefined ? { multiSelect } : {}),
  }
}

export async function visibleTopicDecisions(topic: TopicRequests) {
  return (await pendingTopicDecisions(topic)).map((request) => ({
    id: request.id,
    category: request.category,
    revision: request.revision ?? 0,
    ...projectQuestion(request),
    ...(request.questions?.length ? { questions: request.questions.map(projectQuestion) } : {}),
  }))
}

export async function answerableTopicDecision(topic: TopicRequests, id: string) {
  return (await pendingTopicDecisions(topic)).find((request) => request.id === id)
}

export async function withdrawTopicDecisions({
  sessionId,
  userId,
  teamId,
  botTopicOf,
}: AgentConversation): Promise<void> {
  if (!botTopicOf || !teamId) return
  await closeInputRequestsWhere({ sessionId, userId, teamId, botTopicOf }, ordinary, 'withdrawn')
}
