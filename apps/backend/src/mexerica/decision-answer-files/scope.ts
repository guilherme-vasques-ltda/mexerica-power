// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import type { AgentConversation } from '@/lib/agent/db/shared'
import type { InputRequest } from '@/lib/agent/db/pending-decision'
import type { Filter } from 'mongodb'

/** Only the owner of a private conversation can send files through a free-answer card. */
export function privateAnswerConversation(conversation: AgentConversation, ownerId: string) {
  return (
    conversation.userId === ownerId &&
    !!conversation.teamId &&
    !conversation.kind &&
    !conversation.archivedAt &&
    !conversation.public &&
    (!conversation.generalAccess || conversation.generalAccess === 'none') &&
    !conversation.botTopicOf &&
    !conversation.external &&
    !conversation.webhookId &&
    !conversation.guestAgentIds?.length &&
    !conversation.originChannelIds?.length &&
    !conversation.participantIds?.some((id) => id !== ownerId)
  )
}

/** The same boundaries while closing the card atomically, after an upload may have taken time. */
export function privateAnswerConversationFilter(
  ownerId: string,
  teamId: string,
): Filter<AgentConversation> {
  return {
    teamId,
    kind: { $exists: false },
    generalAccess: { $nin: ['reply', 'view'] },
    public: { $ne: true },
    botTopicOf: { $exists: false },
    external: { $exists: false },
    webhookId: { $exists: false },
    'guestAgentIds.0': { $exists: false },
    participantIds: { $not: { $elemMatch: { $ne: ownerId } } },
    'originChannelIds.0': { $exists: false },
    archivedAt: { $exists: false },
  }
}

export function canAttachAnswers(request: InputRequest) {
  return (
    request.category === 'preference' &&
    !request.planId &&
    !('mexericaConnect' in request) &&
    !('mexericaSettings' in request) &&
    !request.secretName &&
    !request.desktop &&
    !request.about?.length &&
    !request.slackMessages?.length &&
    !request.slackPublishPending &&
    (!request.expiresAt || new Date(request.expiresAt).getTime() > Date.now()) &&
    questionsOf(request).some((question) => !question.options?.length)
  )
}

export const questionsOf = (request: InputRequest) =>
  request.questions?.length ? request.questions : [request]

export const ANSWER_FILE_LIMIT = 20

export const ANSWER_FILE_PREFIX = 'mexerica:answer:'

export function answerFileLabel(requestId: string, revision: number, index: number) {
  return `${ANSWER_FILE_PREFIX}${String(revision)}:${String(index)}:${requestId}`
}
