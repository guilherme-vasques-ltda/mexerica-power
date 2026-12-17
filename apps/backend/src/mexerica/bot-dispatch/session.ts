import { createHash } from 'node:crypto'

import { startConversationTurn } from '@/lib/agent/conversation-turn'
import { systemSender } from '@/lib/agent/message-metadata'
import { resourceCredentialAllowed } from '@/lib/agent/session-resource-lookup'
import { logError, logEvent } from '@/lib/observability'

import { canActorDispatchBot } from './auth'
import {
  BotDispatchTransientError,
  claimBotDispatchConfirmation,
  claimBotDispatchDelivery,
  findAcceptedDelivery,
  markBotDispatchConfirmed,
  markBotDispatchDispatched,
  releaseBotDispatchConfirmation,
  releaseBotDispatchDelivery,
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
} from './idempotency'
import type { SessionResourceDraft } from './work-session'
import type { AgentConversation } from '@/lib/agent/db'
import type { SessionResource } from '@/lib/agent/session-resources'

export { buildExternalWebhookPrompt, MAX_TOTAL_PROMPT_CHARS } from './prompt'
export { ensureBotWorkSession, findBotResourceSessionIds, listTeamBots } from './work-session'
export type { SessionResourceDraft } from './work-session'

function ignoreNonFatalError(): void {
  return
}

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
  ) => Promise<AgentConversation | null>
  startTurn: typeof startConversationTurn
}

// Wrap module imports in arrow calls so Bun test doubles resolve live bindings
// regardless of file import order across shared test buckets.
function defaultTurnDeps(): BotTurnDeps {
  return {
    checkCredentialAllowed: (bot, resource, actorId) =>
      resourceCredentialAllowed(bot, resource, actorId),
    findAcceptedDelivery: (key) => findAcceptedDelivery(key),
    claimDelivery: (key) => claimBotDispatchDelivery(key),
    renewLease: (key, leaseToken) => renewBotDispatchLease(key, leaseToken),
    releaseDelivery: (key, leaseToken) => releaseBotDispatchDelivery(key, leaseToken),
    markDispatched: (key, sessionId, leaseToken) =>
      markBotDispatchDispatched(key, sessionId, leaseToken),
    claimConfirmation: (key) => claimBotDispatchConfirmation(key),
    markConfirmed: (key, leaseToken, commentId) =>
      markBotDispatchConfirmed(key, leaseToken, commentId),
    releaseConfirmation: (key, leaseToken) => releaseBotDispatchConfirmation(key, leaseToken),
    ensureLinkedSession: (bot, resource, title, firstMessage) =>
      ensureBotWorkSession(bot, resource, title, firstMessage),
    startTurn: (...args) => startConversationTurn(...args),
  }
}

export type DispatchBotTurnResult = {
  dispatched: boolean
  sessionId?: string
  handledSessionId?: string
  commentNeeded: boolean
  reason?: 'actor_denied' | 'credential_denied' | 'duplicate_delivery' | 'session_unavailable'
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

function buildTurnMessageId(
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

async function authorizeTurnDispatch(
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

async function runClaimedTurn(
  input: DispatchTurnInput,
  deps: BotTurnDeps,
  deliveryKey: BotDispatchDeliveryKey,
  leaseToken: string,
): Promise<DispatchBotTurnResult> {
  const session = await deps.ensureLinkedSession(
    input.bot,
    input.resource,
    input.sessionTitle,
    input.promptText,
  )

  if (!session?.teamId) {
    await deps.releaseDelivery(deliveryKey, leaseToken).catch(ignoreNonFatalError)

    return { dispatched: false, commentNeeded: false, reason: 'session_unavailable' }
  }
  if (!(await deps.renewLease(deliveryKey, leaseToken))) {
    throw new BotDispatchTransientError('Lost webhook dispatch lease before starting turn')
  }
  const messageId = buildTurnMessageId(
    input.provider,
    input.deliveryId,
    session.sessionId,
    input.bot.sessionId,
  )
  const senderName = input.provider === 'github' ? 'GitHub Webhook' : 'Linear Webhook'
  // Omit provider resourceUrl from systemSender metadata so no external URL renders before fenceUntrusted.
  const { run } = await deps.startTurn(
    {
      userId: session.userId,
      teamId: session.teamId,
      targetSessionId: session.sessionId,
      messageId,
      locale: session.metadata?.locale ?? 'en-US',
    },
    session,
    input.promptText,
    'agent.resource',
    systemSender(`mexerica-webhook:${input.provider}`, senderName),
  )

  void run.catch((error: unknown) => {
    logError('mexerica.bot_dispatch.turn_run_failed', error, {
      provider: input.provider,
      session_id: session.sessionId,
      bot_session_id: input.bot.sessionId,
    })
  })
  const marked = await deps.markDispatched(deliveryKey, session.sessionId, leaseToken)

  if (!marked) {
    const accepted = await deps.findAcceptedDelivery(deliveryKey)

    if (accepted) {
      return {
        dispatched: false,
        sessionId: accepted.sessionId,
        handledSessionId: accepted.sessionId,
        commentNeeded: false,
        reason: 'duplicate_delivery',
      }
    }
    throw new BotDispatchTransientError('Lost webhook dispatch lease before committing receipt')
  }

  return {
    dispatched: true,
    sessionId: session.sessionId,
    handledSessionId: session.sessionId,
    commentNeeded: true,
  }
}

export async function dispatchTurnToBot(input: DispatchTurnInput): Promise<DispatchBotTurnResult> {
  const deps: BotTurnDeps = { ...defaultTurnDeps(), ...input.deps }
  const deliveryKey: BotDispatchDeliveryKey = {
    provider: input.provider,
    deliveryId: input.deliveryId,
    resourceKey: input.resourceKey,
    botId: input.bot.sessionId,
  }
  const prior = await deps.findAcceptedDelivery(deliveryKey)
  const denied = await authorizeTurnDispatch(input, deps)

  if (prior) {
    return {
      dispatched: false,
      sessionId: prior.sessionId,
      handledSessionId: prior.sessionId,
      commentNeeded: !prior.commentPosted && !denied,
      reason: 'duplicate_delivery',
    }
  }
  if (denied) return denied
  const teamId = input.bot.teamId

  if (!teamId) return { dispatched: false, commentNeeded: false, reason: 'session_unavailable' }
  const claim = await deps.claimDelivery({ ...deliveryKey, teamId, ownerId: input.bot.userId })

  if (claim.kind === 'already_dispatched') {
    return {
      dispatched: false,
      sessionId: claim.sessionId,
      handledSessionId: claim.sessionId,
      commentNeeded: !claim.commentPosted,
      reason: 'duplicate_delivery',
    }
  }
  if (claim.kind === 'in_flight') {
    throw new BotDispatchTransientError('Webhook delivery is currently in flight')
  }

  try {
    return await runClaimedTurn(input, deps, deliveryKey, claim.leaseToken)
  } catch (error) {
    await deps.releaseDelivery(deliveryKey, claim.leaseToken).catch(ignoreNonFatalError)
    if (error instanceof BotDispatchTransientError) throw error
    throw new BotDispatchTransientError(
      error instanceof Error ? error.message : 'Failed to enqueue webhook bot turn',
    )
  }
}
