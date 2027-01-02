import { createHash } from 'node:crypto'

import { config } from '@/config'
import { startConversationTurn } from '@/lib/agent/conversation-turn'
import { getConversationBySessionId } from '@/lib/agent/db'
import { startQuestionChain } from '@/lib/agent/question-chain-start'
import { systemSender } from '@/lib/agent/message-metadata'
import { resourceCredentialAllowed } from '@/lib/agent/session-resource-lookup'
import { enqueueBotDispatchTurn, inspectQueuedJob } from '@/lib/agent/thread-queue'
import { logEvent } from '@/lib/observability'

import { canActorDispatchBot } from './auth'
import { DeterministicPreEnqueueError, QueuedJobProducerConflictError } from './bullmq-job-guard'
import { BotDispatchAuthorizationRevokedError } from './deferred-requeue'
import {
  BotDispatchTransientError,
  claimBotDispatchConfirmation,
  claimBotDispatchDelivery,
  claimSessionDelivery,
  findAcceptedDelivery,
  findAdmittedDeliveryForBot,
  markBotDispatchConfirmed,
  markBotDispatchDispatched,
  markSessionDeliveryAdmitted,
  releaseBotDispatchConfirmation,
  releaseBotDispatchDelivery,
  releaseSessionDelivery,
  renewBotDispatchLease,
} from './idempotency'
import { canonicalGithubDeliveryMessageId } from './resource-guard'
import { revalidateBotDispatchJob } from './turn-executor'
import { ensureBotWorkSession } from './work-session'

import type {
  AcceptedDeliveryReceipt,
  AdmittedBotDeliveryLookup,
  BotDispatchDeliveryKey,
  BotDispatchProvider,
  ClaimConfirmationOutcome,
  ClaimDeliveryOutcome,
  ClaimSessionDeliveryOutcome,
  InspectQueuedJobFn,
  ReconcileProducerConflictFn,
  SessionDeliveryClaimInput,
} from './idempotency'
import type { EnsureBotWorkSessionResult, SessionResourceDraft } from './work-session'
import type { AgentConversation } from '@/lib/agent/db'
import type { SessionResource } from '@/lib/agent/session-resources'
import type { BotDispatchExternalActor, BotDispatchTurnJob } from '@/lib/agent/thread-queue'

export type BotTurnDeps = {
  checkCredentialAllowed: (
    bot: AgentConversation,
    resource: Pick<SessionResource, 'provider' | 'integrationId'>,
    actorId: string,
  ) => Promise<boolean>
  findAcceptedDelivery: (key: BotDispatchDeliveryKey) => Promise<AcceptedDeliveryReceipt | null>
  findAdmittedDelivery: (key: BotDispatchDeliveryKey) => Promise<AdmittedBotDeliveryLookup | null>
  claimDelivery: (
    key: BotDispatchDeliveryKey & { teamId: string; ownerId: string },
  ) => Promise<ClaimDeliveryOutcome>
  renewLease: (key: BotDispatchDeliveryKey, leaseToken: string) => Promise<boolean>
  releaseDelivery: (key: BotDispatchDeliveryKey, leaseToken: string) => Promise<void>
  markDispatched: (
    key: BotDispatchDeliveryKey,
    sessionId: string,
    leaseToken: string,
  ) => Promise<boolean>
  claimSessionDelivery: (input: SessionDeliveryClaimInput) => Promise<ClaimSessionDeliveryOutcome>
  markSessionDeliveryAdmitted: (
    provider: BotDispatchProvider,
    deliveryId: string,
    sessionId: string,
    leaseToken: string,
  ) => Promise<boolean>
  releaseSessionDelivery: (
    provider: BotDispatchProvider,
    deliveryId: string,
    sessionId: string,
    leaseToken: string,
  ) => Promise<void>
  claimConfirmation: (key: BotDispatchDeliveryKey) => Promise<ClaimConfirmationOutcome>
  markConfirmed: (
    key: BotDispatchDeliveryKey,
    leaseToken: string,
    commentId?: string,
  ) => Promise<void>
  releaseConfirmation: (key: BotDispatchDeliveryKey, leaseToken: string) => Promise<void>
  ensureLinkedSession: (
    bot: AgentConversation,
    resource: SessionResourceDraft,
    sessionTitle: string,
    firstMessage: string,
  ) => Promise<EnsureBotWorkSessionResult>
  getConversation: (sessionId: string) => Promise<AgentConversation | null>
  enqueueTurn?: (job: BotDispatchTurnJob) => Promise<void>
  inspectQueuedJob?: InspectQueuedJobFn
  reconcileProducerConflict?: ReconcileProducerConflictFn
  revalidateSyncTurn: (job: BotDispatchTurnJob) => Promise<boolean>
  startTurn: typeof startConversationTurn
}

export type DispatchBotTurnResult = {
  dispatched: boolean
  sessionId?: string
  handledSessionId?: string
  blockedSessionIds?: string[]
  commentNeeded: boolean
  reason?:
    | 'actor_denied'
    | 'credential_denied'
    | 'duplicate_delivery'
    | 'ambiguous_session'
    | 'session_unavailable'
}

export type DispatchTurnInput = {
  provider: BotDispatchProvider
  deliveryId: string
  resourceKey: string
  resource: SessionResourceDraft
  bot: AgentConversation
  verifiedActorUserId: string | null
  externalActor?: BotDispatchExternalActor
  sessionTitle: string
  promptText: string
  deps?: Partial<BotTurnDeps>
}

// Wrap module imports in arrow calls so Bun test doubles resolve live bindings
// regardless of file import order across shared test buckets.
export function defaultTurnDeps(): BotTurnDeps {
  return {
    checkCredentialAllowed: (bot, resource, actorId) =>
      resourceCredentialAllowed(bot, resource, actorId),
    findAcceptedDelivery: (key) => findAcceptedDelivery(key),
    findAdmittedDelivery: (key) => findAdmittedDeliveryForBot(key),
    claimDelivery: (key) => claimBotDispatchDelivery(key),
    renewLease: (key, leaseToken) => renewBotDispatchLease(key, leaseToken),
    releaseDelivery: (key, leaseToken) => releaseBotDispatchDelivery(key, leaseToken),
    markDispatched: (key, sessionId, leaseToken) =>
      markBotDispatchDispatched(key, sessionId, leaseToken),
    claimSessionDelivery: (input) => claimSessionDelivery(input),
    markSessionDeliveryAdmitted: (provider, deliveryId, sessionId, leaseToken) =>
      markSessionDeliveryAdmitted(provider, deliveryId, sessionId, leaseToken),
    releaseSessionDelivery: (provider, deliveryId, sessionId, leaseToken) =>
      releaseSessionDelivery(provider, deliveryId, sessionId, leaseToken),
    claimConfirmation: (key) => claimBotDispatchConfirmation(key),
    markConfirmed: (key, leaseToken, commentId) =>
      markBotDispatchConfirmed(key, leaseToken, commentId),
    releaseConfirmation: (key, leaseToken) => releaseBotDispatchConfirmation(key, leaseToken),
    ensureLinkedSession: (bot, resource, title, firstMessage) =>
      ensureBotWorkSession(bot, resource, title, firstMessage),
    getConversation: (sessionId) => getConversationBySessionId(sessionId),
    ...(config.redis.enabled
      ? {
          enqueueTurn: (job: BotDispatchTurnJob) => enqueueBotDispatchTurn(job),
          inspectQueuedJob: (jobId: string) => inspectQueuedJob(jobId),
        }
      : {}),
    revalidateSyncTurn: async (job) => {
      const fresh = await getConversationBySessionId(job.sessionId)

      return await revalidateBotDispatchJob(fresh, job)
    },
    startTurn: (...args) => startConversationTurn(...args),
  }
}

export function buildTurnMessageId(
  provider: BotDispatchProvider,
  deliveryId: string,
  sessionId: string,
  botId: string,
): string {
  if (provider === 'github') return canonicalGithubDeliveryMessageId(sessionId, deliveryId)

  return createHash('sha256')
    .update(JSON.stringify(['mexerica-bot-dispatch', provider, deliveryId, sessionId, botId]))
    .digest('hex')
}

export async function authorizeTurnDispatch(
  input: DispatchTurnInput,
  deps: BotTurnDeps,
): Promise<DispatchBotTurnResult | null> {
  if (!canActorDispatchBot({ bot: input.bot, verifiedActorUserId: input.verifiedActorUserId })) {
    logEvent('warn', 'mexerica.bot_dispatch.bot_actor_denied', {
      provider: input.provider,
      bot_session_id: input.bot.sessionId,
      team_id: input.bot.teamId,
    })

    return { dispatched: false, commentNeeded: false, reason: 'actor_denied' }
  }
  if (!input.verifiedActorUserId) {
    return { dispatched: false, commentNeeded: false, reason: 'actor_denied' }
  }
  const allowed = await deps.checkCredentialAllowed(
    input.bot,
    { provider: input.resource.provider, integrationId: input.resource.integrationId },
    input.verifiedActorUserId,
  )

  if (!allowed) {
    logEvent('warn', 'mexerica.bot_dispatch.credential_denied', {
      provider: input.provider,
      bot_session_id: input.bot.sessionId,
      team_id: input.bot.teamId,
      resource_key: input.resourceKey,
    })

    return { dispatched: false, commentNeeded: false, reason: 'credential_denied' }
  }
  if (!input.bot.teamId) {
    return { dispatched: false, commentNeeded: false, reason: 'session_unavailable' }
  }

  return null
}

/** Durably enqueue or run synchronously under lock with deferRequeue before marking dispatched. */
export async function admitTurnDurably(
  input: DispatchTurnInput,
  deps: BotTurnDeps,
  session: AgentConversation & { teamId: string },
  messageId: string,
): Promise<void> {
  if (!input.verifiedActorUserId || !input.externalActor) {
    throw new DeterministicPreEnqueueError(
      'Verified external actor identity is required for bot dispatch',
    )
  }
  const senderName = input.provider === 'github' ? 'GitHub Webhook' : 'Linear Webhook'
  const locale = session.metadata?.locale ?? 'en-US'
  const job: BotDispatchTurnJob = {
    sessionId: session.sessionId,
    userId: session.userId,
    teamId: session.teamId,
    messageId,
    locale,
    promptText: input.promptText,
    provider: input.provider,
    senderName,
    botSessionId: input.bot.sessionId,
    deliveryId: input.deliveryId,
    resourceKey: input.resourceKey,
    verifiedActorUserId: input.verifiedActorUserId,
    externalActor: input.externalActor,
    resourceScope: {
      key: input.resource.key,
      provider: input.provider,
      integrationId: input.resource.integrationId,
    },
  }

  if (deps.enqueueTurn) {
    await deps.enqueueTurn(job)
    if (deps.inspectQueuedJob) {
      const inspected = await deps.inspectQueuedJob(messageId)

      if (inspected.kind === 'admitted' && inspected.source === 'bot_dispatch') return
      if (inspected.kind === 'admitted' && inspected.source !== 'bot_dispatch') {
        throw new QueuedJobProducerConflictError(
          'bot_dispatch',
          inspected.source,
          messageId,
          inspected.state,
        )
      }
      throw new BotDispatchTransientError(
        `Queued bot dispatch job could not be verified (${inspected.kind})`,
      )
    }

    return
  }
  const attribution = systemSender(`mexerica-webhook:${input.provider}`, senderName)
  const { status, run } = await deps.startTurn(
    {
      userId: session.userId,
      teamId: session.teamId,
      targetSessionId: session.sessionId,
      messageId,
      locale,
      deferRequeue: true,
      beforeRun: async () => {
        if (!(await deps.revalidateSyncTurn(job))) {
          throw new BotDispatchAuthorizationRevokedError()
        }
      },
    },
    session,
    input.promptText,
    'agent.resource',
    input.provider === 'github' ? startQuestionChain(attribution, messageId) : attribution,
  )

  if (status === 'started') await run
}
