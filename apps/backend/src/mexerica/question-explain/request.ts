import { randomUUID } from 'node:crypto'

import { systemSender } from '@/lib/agent/message-metadata'
import { hasPendingUserMessage } from '@/lib/agent/pending-messages'
import { queuedAnswers } from '@/lib/agent/pending-queue'
import { ownBody } from '@/lib/agent/tools-skilled/decision-tools'
import { AppError } from '@/lib/errors'
import { logError } from '@/lib/observability'

import { explainable, EXPLANATIONS_MAX, explanationPending } from './record'
import { claimExplanation, keepExplanationPending, releaseExplanation } from './store'

import type { AgentConversation } from '@/lib/agent/db/shared'
import type { InputRequest } from '@/lib/agent/db/pending-decision'

/** Not the sender of an answer's notice, which clients and the queue read as an answer. */
export const EXPLAIN_SENDER = 'mexerica:question-explain'
const BODY_EXCERPT = 2_000

/**
 * What the Bot is woken with: first, that nothing was decided. An app without the row of its own for
 * it shows these words in a Task, so how to write for the person is said in the tool's field instead.
 */
export function explainNotice(
  request: InputRequest,
  who: { displayName: string; owner: boolean },
): string {
  const body = ownBody(request.body, request.questions)?.slice(0, BODY_EXCERPT)
  const previous = request.explain?.text
  const questions = request.questions?.map(({ question, options }) => {
    const choices = options?.length ? ` (${options.join(' | ')})` : ''

    return `- ${question}${choices}`
  })

  return [
    `A person asked you to explain your question (requestId ${request.id}) in plainer words. This is not an answer, an approval or a refusal: nothing was decided and the question is still open.`,
    `Asked for by: ${JSON.stringify(who.displayName)}, ${who.owner ? "this conversation's owner" : 'a teammate'}`,
    `Question: ${request.question}`,
    ...(body ? [`Context you gave: ${body}`] : []),
    ...(request.options?.length ? [`Options: ${request.options.join(' | ')}`] : []),
    ...(questions?.length ? ['Questions on the card:', ...questions] : []),
    ...(previous
      ? [
          `Your last explanation: ${JSON.stringify(previous)}`,
          'Explain it another way this time, with a different example.',
        ]
      : []),
    'Call update_user_decision with this requestId and only `explanation`, then end your turn. Do not change, withdraw or repeat the question, and do none of the work that depends on its answer.',
  ].join('\n')
}

/**
 * A person asks for an open question in plainer words: the Bot that asked is woken to write it on
 * the card, in a turn that runs as that person. The question is not touched. A second tap, while
 * one is on its way, wakes nobody.
 */
export async function explainDecision(args: {
  conversation: AgentConversation
  requestId: string
  actor: { id: string; displayName: string }
  teamId: string
}): Promise<void> {
  const { conversation, requestId, actor, teamId } = args
  const { userId, sessionId } = conversation
  const request = conversation.inputRequests?.find((entry) => entry.id === requestId)

  if (request?.status !== 'open' || (await queuedAnswers(userId, sessionId)).has(requestId))
    throw new AppError(409, 'decision_already_answered', 'This question is no longer open')
  if (!explainable(request, conversation.botTopicOf))
    throw new AppError(409, 'decision_not_explainable', 'This card cannot be explained here')
  if (explanationPending(request)) return
  const waiting = request.explain?.messageId

  if (waiting && (await hasPendingUserMessage(userId, sessionId, waiting)))
    return keepExplanationPending(conversation, requestId, waiting)
  if ((request.explain?.written ?? 0) >= EXPLANATIONS_MAX)
    throw new AppError(409, 'decision_not_explainable', 'This question was already explained')
  const messageId = randomUUID()

  // Lost to another tap, or to an answer: either way there is nobody left to wake.
  if (!(await claimExplanation(conversation, requestId, messageId))) return
  const release = () =>
    releaseExplanation(conversation, requestId, messageId).catch((error: unknown) =>
      logError('agent.decision.explain_release_failed', error, { session_id: sessionId }),
    )
  const { startConversationTurn } = await import('@/lib/agent/conversation-turn')
  const { status, run } = await startConversationTurn(
    {
      userId,
      actorUserId: actor.id,
      teamId,
      targetSessionId: sessionId,
      messageId,
      locale: conversation.metadata?.locale ?? 'en-US',
    },
    conversation,
    explainNotice(request, { displayName: actor.displayName, owner: actor.id === userId }),
    'agent.resource',
    systemSender(EXPLAIN_SENDER, 'Mexerica'),
  ).catch(async (error: unknown) => {
    await release()
    throw error
  })

  // Queued behind another turn, its own is still to come.
  if (status === 'queued') return
  void run
    .catch((error: unknown) =>
      logError('agent.decision.explain_turn_failed', error, { session_id: sessionId }),
    )
    .then(release)
}
