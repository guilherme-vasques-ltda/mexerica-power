import { createHash } from 'node:crypto'

import { config } from '@/config'
import { startConversationTurn } from '@/lib/agent/conversation-turn'
import { resourceCredentialAllowed } from '@/lib/agent/session-resource-lookup'
import { enqueueBotDispatchTurn } from '@/lib/agent/thread-queue'

import {
  claimBotDispatchConfirmation,
  claimBotDispatchDelivery,
  claimSessionDelivery,
  findAcceptedDelivery,
  markBotDispatchConfirmed,
  markBotDispatchDispatched,
  markSessionDeliveryAdmitted,
  releaseBotDispatchConfirmation,
  releaseBotDispatchDelivery,
  releaseSessionDelivery,
  renewBotDispatchLease,
} from './idempotency'
import { canonicalGithubDeliveryMessageId } from './resource-guard'
import { ensureBotWorkSession } from './work-session'

import type {
  AcceptedDeliveryReceipt,
  BotDispatchDeliveryKey,
  BotDispatchProvider,
  ClaimConfirmationOutcome,
  ClaimDeliveryOutcome,
  ClaimSessionDeliveryOutcome,
  SessionDeliveryClaimInput,
} from './idempotency'
import type { EnsureBotWorkSessionResult, SessionResourceDraft } from './work-session'
import type { AgentConversation } from '@/lib/agent/db'
import type { SessionResource } from '@/lib/agent/session-resources'
import type { BotDispatchTurnJob } from '@/lib/agent/thread-queue'

export type BotTurnDeps = {
  checkCredentialAllowed: (
    bot: AgentConversation,
    resource: Pick<SessionResource, 'provider' | 'integrationId'>,
    actorId: string,
  ) => Promise<boolean>
  findAcceptedDelivery: (key: BotDispatchDeliveryKey) => Promise<AcceptedDeliveryReceipt | null>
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
  enqueueTurn?: (job: BotDispatchTurnJob) => Promise<void>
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
    // Read config directly so process-wide redis mocks in shared test buckets cannot pollute this choice.
    ...(config.redis.enabled
      ? { enqueueTurn: (job: BotDispatchTurnJob) => enqueueBotDispatchTurn(job) }
      : {}),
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
