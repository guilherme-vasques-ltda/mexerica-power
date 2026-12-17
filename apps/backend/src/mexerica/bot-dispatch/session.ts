import { systemSender } from '@/lib/agent/message-metadata'
import { logEvent } from '@/lib/observability'

import { canActorDispatchBot } from './auth'
import { BotDispatchTransientError } from './idempotency'
import { buildTurnMessageId, defaultTurnDeps } from './session-deps'

import type { BotDispatchDeliveryKey } from './idempotency'
import type { BotTurnDeps, DispatchBotTurnResult, DispatchTurnInput } from './session-deps'
import type { AgentConversation } from '@/lib/agent/db'

export { buildExternalWebhookPrompt, MAX_TOTAL_PROMPT_CHARS } from './prompt'
export type { BotTurnDeps, DispatchBotTurnResult, DispatchTurnInput } from './session-deps'
export { ensureBotWorkSession, findBotResourceSessionIds, listTeamBots } from './work-session'
export type { EnsureBotWorkSessionResult, SessionResourceDraft } from './work-session'

function ignoreNonFatalError(): void {
  return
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

/**
 * Durably persist or finish admission of the turn BEFORE marking the webhook
 * delivery dispatched and returning HTTP 200/204, so process shutdown right
 * after ACK can never lose an idle session's turn.
 */
async function admitTurnDurably(
  input: DispatchTurnInput,
  deps: BotTurnDeps,
  session: AgentConversation & { teamId: string },
  messageId: string,
): Promise<void> {
  const senderName = input.provider === 'github' ? 'GitHub Webhook' : 'Linear Webhook'
  const locale = session.metadata?.locale ?? 'en-US'

  if (deps.enqueueTurn) {
    await deps.enqueueTurn({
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
      ...(input.verifiedActorUserId ? { verifiedActorUserId: input.verifiedActorUserId } : {}),
    })

    return
  }
  // Omit provider resourceUrl from systemSender metadata so no external URL renders before fenceUntrusted.
  const { status, run } = await deps.startTurn(
    {
      userId: session.userId,
      teamId: session.teamId,
      targetSessionId: session.sessionId,
      messageId,
      locale,
    },
    session,
    input.promptText,
    'agent.resource',
    systemSender(`mexerica-webhook:${input.provider}`, senderName),
  )

  // Idle sessions are not yet parked in a durable queue when startTurn returns 'started':
  // await completion before ACKing so shutdown post-ACK cannot drop the turn.
  if (status === 'started') await run
}

async function runClaimedTurn(
  input: DispatchTurnInput,
  deps: BotTurnDeps,
  deliveryKey: BotDispatchDeliveryKey,
  leaseToken: string,
): Promise<DispatchBotTurnResult> {
  const ensured = await deps.ensureLinkedSession(
    input.bot,
    input.resource,
    input.sessionTitle,
    input.promptText,
  )

  if (ensured.kind === 'ambiguous') {
    await deps.releaseDelivery(deliveryKey, leaseToken).catch(ignoreNonFatalError)

    return {
      dispatched: false,
      blockedSessionIds: ensured.candidateSessionIds,
      commentNeeded: false,
      reason: 'ambiguous_session',
    }
  }
  if (ensured.kind !== 'ok' || !ensured.session.teamId) {
    await deps.releaseDelivery(deliveryKey, leaseToken).catch(ignoreNonFatalError)

    return { dispatched: false, commentNeeded: false, reason: 'session_unavailable' }
  }
  const session = ensured.session as AgentConversation & { teamId: string }
  const sessionClaim = await deps.claimSessionDelivery({
    provider: input.provider,
    deliveryId: input.deliveryId,
    sessionId: session.sessionId,
    resourceKey: input.resourceKey,
    botId: input.bot.sessionId,
    teamId: session.teamId,
    ownerId: session.userId,
    source: 'bot_dispatch',
  })

  if (sessionClaim.kind === 'already_admitted') {
    await deps.releaseDelivery(deliveryKey, leaseToken).catch(ignoreNonFatalError)

    return {
      dispatched: false,
      sessionId: session.sessionId,
      handledSessionId: session.sessionId,
      commentNeeded: false,
      reason: 'duplicate_delivery',
    }
  }
  if (sessionClaim.kind === 'in_flight') {
    throw new BotDispatchTransientError('Webhook session delivery is currently in flight')
  }

  try {
    if (!(await deps.renewLease(deliveryKey, leaseToken))) {
      throw new BotDispatchTransientError('Lost webhook dispatch lease before starting turn')
    }
    const messageId = buildTurnMessageId(
      input.provider,
      input.deliveryId,
      session.sessionId,
      input.bot.sessionId,
    )

    await admitTurnDurably(input, deps, session, messageId)
  } catch (error) {
    await deps
      .releaseSessionDelivery(
        input.provider,
        input.deliveryId,
        session.sessionId,
        sessionClaim.leaseToken,
      )
      .catch(ignoreNonFatalError)
    throw error
  }

  await deps.markSessionDeliveryAdmitted(
    input.provider,
    input.deliveryId,
    session.sessionId,
    sessionClaim.leaseToken,
  )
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
