import { DelayedError } from 'bullmq'

import { runTurn } from '@/lib/agent/conversation-turn'
import { agentMessages, getConversationBySessionId } from '@/lib/agent/db'
import { startQuestionChain } from '@/lib/agent/question-chain-start'
import { systemSender } from '@/lib/agent/message-metadata'
import { buildPendingUserMessage, hasPendingUserMessage } from '@/lib/agent/pending-messages'
import { resourceCredentialAllowed } from '@/lib/agent/session-resource-lookup'
import { turnRunner } from '@/lib/agent/turn-runner'
import { canPrincipalsUseAllowList } from '@/lib/byos/access'
import { getTeamMembership } from '@/lib/identity'
import { reportBoxRefusal } from '@/mexerica/sleep-review/delivery'
import { beforeMachine } from '@/mexerica/sleep-review/review'
import { discardSleepReview } from '@/mexerica/sleep-review/store'

import { canActorDispatchBot, resolveVerifiedActorUserId } from './auth'
import { BUSY_DEFERRED_REQUEUE_DELAY_MS, TurnRequeueDeferredError } from './deferred-requeue'
import { checkGithubWritePermission } from './github-api'
import { reconcileWorkerSessionDelivery } from './idempotency'
import { findLinearTeamsByOrganization } from './linear-api'
import { resolveBotAncestor } from './resource-guard'

import type { QueuedJobExecutionResult } from './bullmq-job-guard'
import type { AgentConversation } from '@/lib/agent/db'
import type { SessionResource } from '@/lib/agent/session-resources'
import type { BotDispatchExternalActor, BotDispatchTurnJob } from '@/lib/agent/thread-queue'
import type { Job } from 'bullmq'

export type BotDispatchJobLike = Pick<Job<BotDispatchTurnJob>, 'data' | 'moveToDelayed'>

export type BotDispatchExecutorDeps = {
  getConversation: typeof getConversationBySessionId
  hasPendingMessage: typeof hasPendingUserMessage
  hasPersistedMessage: (userId: string, sessionId: string, messageId: string) => Promise<boolean>
  claimSessionRun: (userId: string, sessionId: string) => Promise<(() => void) | null>
  runTurn: typeof runTurn
  beforeMachine: typeof beforeMachine
  reportBoxRefusal: typeof reportBoxRefusal
  discardSleepReview: typeof discardSleepReview
  getMembership: typeof getTeamMembership
  resolveBotAncestor: typeof resolveBotAncestor
  checkCredentialAllowed: typeof resourceCredentialAllowed
  resolveVerifiedActor: typeof resolveVerifiedActorUserId
  checkGithubWrite: typeof checkGithubWritePermission
  findLinearTeams: typeof findLinearTeamsByOrganization
  reconcileSessionDelivery: typeof reconcileWorkerSessionDelivery
}

function defaultExecutorDeps(): BotDispatchExecutorDeps {
  return {
    getConversation: (sessionId) => getConversationBySessionId(sessionId),
    hasPendingMessage: (userId, sessionId, messageId) =>
      hasPendingUserMessage(userId, sessionId, messageId),
    hasPersistedMessage: async (userId, sessionId, messageId) =>
      Boolean(
        await agentMessages().findOne({ sessionId, userId, messageId }, { projection: { _id: 1 } }),
      ),
    claimSessionRun: (userId, sessionId) => turnRunner.claimAgentRunForSession(userId, sessionId),
    runTurn: (...args) => runTurn(...args),
    beforeMachine,
    reportBoxRefusal,
    discardSleepReview,
    getMembership: (userId, teamId) => getTeamMembership(userId, teamId),
    resolveBotAncestor: (conversation) => resolveBotAncestor(conversation),
    checkCredentialAllowed: (conversation, resource, actorId) =>
      resourceCredentialAllowed(conversation, resource, actorId),
    resolveVerifiedActor: (args) => resolveVerifiedActorUserId(args),
    checkGithubWrite: (installationId, repository, login) =>
      checkGithubWritePermission(installationId, repository, login),
    findLinearTeams: (organizationId) => findLinearTeamsByOrganization(organizationId),
    reconcileSessionDelivery: (provider, deliveryId, sessionId, source, jobId) =>
      reconcileWorkerSessionDelivery(provider, deliveryId, sessionId, source, jobId),
  }
}

async function revalidateExternalIdentityAndPermission(
  conversation: AgentConversation & { teamId: string },
  linked: SessionResource,
  actorUserId: string,
  externalActor: BotDispatchExternalActor,
  deps: BotDispatchExecutorDeps,
): Promise<boolean> {
  if (externalActor.provider === 'github') {
    if (String(externalActor.installationId) !== linked.integrationId) return false
    const verified = await deps.resolveVerifiedActor({
      provider: 'github',
      providerUserId: externalActor.providerUserId,
      teamId: conversation.teamId,
    })

    if (verified !== actorUserId) return false
    const verdict = await deps.checkGithubWrite(
      externalActor.installationId,
      externalActor.repository,
      externalActor.login,
    )

    return verdict === 'allowed'
  }
  const verified = await deps.resolveVerifiedActor({
    provider: 'linear',
    providerUserId: externalActor.providerUserId,
    teamId: conversation.teamId,
    workspaceId: externalActor.organizationId,
  })

  if (verified !== actorUserId) return false
  const matches = await deps.findLinearTeams(externalActor.organizationId)

  if (matches.length !== 1) return false
  const [match] = matches

  if (
    match?.teamId.toHexString() !== conversation.teamId ||
    match.binding.id.toHexString() !== linked.integrationId
  ) {
    return false
  }

  return canPrincipalsUseAllowList(match.binding.access?.memberAllowList, [actorUserId])
}

function hasValidConversationAndJobScope(
  conversation: AgentConversation | null,
  job: Partial<BotDispatchTurnJob>,
): conversation is AgentConversation & { teamId: string } {
  if (
    !conversation?.teamId ||
    conversation.archivedAt ||
    conversation.userId !== job.userId ||
    conversation.teamId !== job.teamId
  ) {
    return false
  }

  return Boolean(
    job.verifiedActorUserId &&
    job.externalActor &&
    job.resourceScope &&
    job.externalActor.provider === job.provider &&
    job.resourceScope.provider === job.provider,
  )
}

/**
 * Full fail-closed worker-side revalidation for a durable Bot dispatch job:
 * verifies conversation state, Bot ancestry continuity, team membership, Bot
 * access, resource binding still present and allowed, external identity still
 * linked to the actor, and current provider permission (`canPush` / Linear allowlist).
 */
export async function revalidateBotDispatchJob(
  conversation: AgentConversation | null,
  job: BotDispatchTurnJob,
  deps: BotDispatchExecutorDeps = defaultExecutorDeps(),
): Promise<boolean> {
  if (!hasValidConversationAndJobScope(conversation, job)) return false
  const bot = await deps.resolveBotAncestor(conversation)

  if (bot?.sessionId !== job.botSessionId) return false
  if (!(await deps.getMembership(job.verifiedActorUserId, conversation.teamId))) return false
  if (!canActorDispatchBot({ bot, verifiedActorUserId: job.verifiedActorUserId })) return false

  const linked = conversation.linkedResources?.find(
    (entry) =>
      entry.key === job.resourceScope.key &&
      entry.provider === job.resourceScope.provider &&
      entry.integrationId === job.resourceScope.integrationId,
  )

  if (!linked) return false
  if (!(await deps.checkCredentialAllowed(conversation, linked, job.verifiedActorUserId))) {
    return false
  }

  return await revalidateExternalIdentityAndPermission(
    conversation,
    linked,
    job.verifiedActorUserId,
    job.externalActor,
    deps,
  )
}

/**
 * Execute a durably queued Bot dispatch turn on the BullMQ worker.
 * Acquires the exclusive session run claim FIRST — if the session is busy,
 * delays the BullMQ job (`DelayedError`, zero attempt burn) instead of parking
 * in `pending-messages`, so full authorization revalidation always runs fresh
 * at the exact moment of execution.
 */
function skippedResult(job: BotDispatchTurnJob, reason: string): QueuedJobExecutionResult {
  return { executed: false, producer: 'bot_dispatch', jobId: job.messageId, reason }
}

function executedResult(job: BotDispatchTurnJob): QueuedJobExecutionResult {
  return {
    executed: true,
    producer: 'bot_dispatch',
    jobId: job.messageId,
    ...(job.enqueueNonce ? { enqueueNonce: job.enqueueNonce } : {}),
  }
}

export async function executeBotDispatchTurn(
  bullJob: BotDispatchJobLike,
  token: string | undefined,
  depsOverrides?: Partial<BotDispatchExecutorDeps>,
): Promise<QueuedJobExecutionResult> {
  const deps: BotDispatchExecutorDeps = { ...defaultExecutorDeps(), ...depsOverrides }
  const job = bullJob.data
  const initial = await deps.getConversation(job.sessionId)

  if (!initial?.teamId || initial.archivedAt || initial.userId !== job.userId) {
    await deps.discardSleepReview(job.messageId)

    return skippedResult(job, 'conversation_unavailable')
  }
  const release = await deps.claimSessionRun(job.userId, job.sessionId)

  if (!release) {
    await bullJob.moveToDelayed(Date.now() + BUSY_DEFERRED_REQUEUE_DELAY_MS, token)
    throw new DelayedError()
  }

  try {
    const conversation = await deps.getConversation(job.sessionId)

    if (!conversation?.teamId) return skippedResult(job, 'conversation_unavailable')
    if (
      (await deps.hasPendingMessage(conversation.userId, conversation.sessionId, job.messageId)) ||
      (await deps.hasPersistedMessage(conversation.userId, conversation.sessionId, job.messageId))
    ) {
      return executedResult(job)
    }
    if (!(await revalidateBotDispatchJob(conversation, job, deps))) {
      await deps.discardSleepReview(job.messageId)

      return skippedResult(job, 'authorization_denied')
    }

    const deliveryState = await deps.reconcileSessionDelivery(
      job.provider,
      job.deliveryId,
      conversation.sessionId,
      'bot_dispatch',
      job.messageId,
    )

    if (deliveryState === 'conflict') return skippedResult(job, 'delivery_conflict')

    const attribution = systemSender(`mexerica-webhook:${job.provider}`, job.senderName)
    const pending = {
      ...buildPendingUserMessage({
        renderedText: job.promptText,
        metadata:
          job.provider === 'github' ? startQuestionChain(attribution, job.messageId) : attribution,
        source: 'agent.resource',
        actorUserId: conversation.userId,
      }),
      id: job.messageId,
    }

    const scope = {
      userId: conversation.userId,
      teamId: conversation.teamId,
      targetSessionId: conversation.sessionId,
      locale: job.locale,
    }

    try {
      const review = await deps.beforeMachine(conversation, job, {
        revalidate: async () =>
          revalidateBotDispatchJob(await deps.getConversation(job.sessionId), job, deps),
      })

      if (review === 'reviewed') return executedResult(job)
      if (review === 'denied') return skippedResult(job, 'authorization_denied')
      if (review === 'refused') {
        await deps.reportBoxRefusal(scope, pending)

        return skippedResult(job, 'box_refused')
      }

      await deps.runTurn({ ...scope, deferRequeue: true }, conversation, 'agent.resource', [
        pending,
      ])
    } catch (error) {
      if (error instanceof TurnRequeueDeferredError) {
        await bullJob.moveToDelayed(Date.now() + error.retryDelayMs, token)
        throw new DelayedError()
      }
      throw error
    }

    return executedResult(job)
  } finally {
    release()
  }
}
