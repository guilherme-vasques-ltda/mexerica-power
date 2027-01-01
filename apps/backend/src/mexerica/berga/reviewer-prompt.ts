import { eligibleBot } from './dispatch-deps'
import { bergaRequests } from './dispatch-store'
import { assertReviewerAllowed, reviewerRuntime, reviewerUnavailable } from './reviewer-runtime'

import type { ReviewerPick } from './reviewer-pick'
import type { PromptTurnArgs } from '@/lib/claude-code-preview/prompt-turn-args'

import { agentConversations } from '@/lib/agent/db/shared'
import { getTeamMembership } from '@/lib/identity'

/** A retry, queued turn or manually reopened job still has the original lock. */
export async function assertActiveReviewer(args: PromptTurnArgs, pick: ReviewerPick) {
  const sessionId = args.conversationId
  const scope = { userId: args.userId, teamId: args.teamId }

  if (
    (args.conversationOwnerUserId ?? args.userId) !== scope.userId ||
    !(await getTeamMembership(scope.userId, scope.teamId))
  )
    throw reviewerUnavailable()
  const [task, request, instance] = await Promise.all([
    agentConversations().findOne(
      { ...scope, sessionId },
      { projection: { parentSessionId: 1, delegation: 1, archivedAt: 1 } },
    ),
    bergaRequests().findOne({ ...scope, 'steps.sessionId': sessionId }),
    reviewerRuntime(scope, pick),
  ])
  const step = request?.steps.find((candidate) => candidate.sessionId === sessionId)

  if (
    !request ||
    request.status === 'stopped' ||
    !step?.requiredReviewer ||
    step.requiredReviewer.runtimeId !== pick.runtimeId ||
    step.requiredReviewer.modelId !== pick.modelId ||
    task?.delegation?.requestId !== step.key ||
    task.parentSessionId !== step.botId ||
    task.archivedAt ||
    instance.id !== args.endpoint.runtimeId ||
    instance.provider !== args.endpoint.provider
  )
    throw reviewerUnavailable()
  const bot = await eligibleBot(scope, step.botId, request.originSessionId)

  await assertReviewerAllowed(scope, bot, pick, request.locale)

  const opening = `delegation-${sessionId}`

  return args.delegationInputId === opening ||
    args.delegationInputId === `${opening}-retry` ||
    (step.retryId !== undefined && args.delegationInputId === step.retryId)
    ? { scope, requestId: request._id, key: step.key }
    : undefined
}
