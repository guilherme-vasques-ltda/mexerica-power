import { BotDispatchAuthorizationRevokedError } from './deferred-requeue'
import {
  BotDispatchTransientError,
  buildSessionDeliveryKey,
  reconcileFailedDurableEnqueue,
} from './idempotency'
import {
  admitTurnDurably,
  authorizeTurnDispatch,
  buildTurnMessageId,
  defaultTurnDeps,
} from './session-deps'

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

function duplicateDeliveryResult(sessionId: string): DispatchBotTurnResult {
  return {
    dispatched: false,
    sessionId,
    handledSessionId: sessionId,
    commentNeeded: false,
    reason: 'duplicate_delivery',
  }
}

async function finalizeDispatchedReceipt(
  deps: BotTurnDeps,
  deliveryKey: BotDispatchDeliveryKey,
  sessionId: string,
  leaseToken: string,
  dispatched: boolean,
): Promise<DispatchBotTurnResult> {
  const marked = await deps.markDispatched(deliveryKey, sessionId, leaseToken)

  if (marked) {
    return {
      dispatched,
      sessionId,
      handledSessionId: sessionId,
      commentNeeded: true,
      ...(!dispatched ? { reason: 'duplicate_delivery' as const } : {}),
    }
  }
  const accepted = await deps.findAcceptedDelivery(deliveryKey)

  if (accepted) {
    return {
      dispatched: false,
      sessionId: accepted.sessionId,
      handledSessionId: accepted.sessionId,
      commentNeeded: !accepted.commentPosted,
      reason: 'duplicate_delivery',
    }
  }
  throw new BotDispatchTransientError(
    dispatched
      ? 'Lost webhook dispatch lease before committing receipt'
      : 'Failed to recover webhook dispatch receipt after admission',
  )
}

async function resolveAlreadyAdmitted(
  deps: BotTurnDeps,
  deliveryKey: BotDispatchDeliveryKey,
  leaseToken: string,
  admitted: { sessionId: string; admittedBy: 'bot_dispatch' | 'resource_webhook' },
): Promise<DispatchBotTurnResult> {
  if (admitted.admittedBy === 'bot_dispatch') {
    return await finalizeDispatchedReceipt(deps, deliveryKey, admitted.sessionId, leaseToken, false)
  }
  await deps.releaseDelivery(deliveryKey, leaseToken).catch(ignoreNonFatalError)

  return duplicateDeliveryResult(admitted.sessionId)
}

type SessionClaimRunArgs = {
  input: DispatchTurnInput
  deps: BotTurnDeps
  deliveryKey: BotDispatchDeliveryKey
  leaseToken: string
  session: AgentConversation & { teamId: string }
  pinnedJobId?: string
}

async function runWithSessionClaim(args: SessionClaimRunArgs): Promise<DispatchBotTurnResult> {
  const { input, deps, deliveryKey, leaseToken, session, pinnedJobId } = args
  const messageId =
    pinnedJobId ??
    buildTurnMessageId(input.provider, input.deliveryId, session.sessionId, input.bot.sessionId)
  const sessionClaim = await deps.claimSessionDelivery({
    provider: input.provider,
    deliveryId: input.deliveryId,
    sessionId: session.sessionId,
    resourceKey: input.resourceKey,
    botId: input.bot.sessionId,
    teamId: session.teamId,
    ownerId: session.userId,
    source: 'bot_dispatch',
    jobId: messageId,
  })

  if (sessionClaim.kind === 'already_admitted') {
    return await resolveAlreadyAdmitted(deps, deliveryKey, leaseToken, {
      sessionId: session.sessionId,
      admittedBy: sessionClaim.admittedBy,
    })
  }
  if (sessionClaim.kind === 'in_flight') {
    throw new BotDispatchTransientError('Webhook session delivery is currently in flight')
  }

  const releaseSession = () =>
    deps
      .releaseSessionDelivery(
        input.provider,
        input.deliveryId,
        session.sessionId,
        sessionClaim.leaseToken,
      )
      .catch(ignoreNonFatalError)

  if (!(await deps.renewLease(deliveryKey, leaseToken))) {
    if (!pinnedJobId) await releaseSession()
    throw new BotDispatchTransientError('Lost webhook dispatch lease before starting turn')
  }

  try {
    await admitTurnDurably(input, deps, session, messageId)
  } catch (error) {
    if (deps.enqueueTurn) {
      const action = await reconcileFailedDurableEnqueue({
        error,
        provider: input.provider,
        deliveryId: input.deliveryId,
        sessionId: session.sessionId,
        sessionDeliveryId: buildSessionDeliveryKey(
          input.provider,
          input.deliveryId,
          session.sessionId,
        ),
        leaseToken: sessionClaim.leaseToken,
        jobId: messageId,
        preservePending: Boolean(pinnedJobId),
        reconcileProducerConflict: deps.reconcileProducerConflict,
        release: deps.releaseSessionDelivery,
      })

      if (action === 'producer_conflict') {
        await deps.releaseDelivery(deliveryKey, leaseToken).catch(ignoreNonFatalError)

        return duplicateDeliveryResult(session.sessionId)
      }
      throw error
    }
    if (!pinnedJobId) await releaseSession()
    throw error
  }

  const sessionAdmitted = await deps.markSessionDeliveryAdmitted(
    input.provider,
    input.deliveryId,
    session.sessionId,
    sessionClaim.leaseToken,
  )

  if (!sessionAdmitted) {
    throw new BotDispatchTransientError('Lost webhook session delivery lease after admission')
  }

  return await finalizeDispatchedReceipt(deps, deliveryKey, session.sessionId, leaseToken, true)
}

async function runClaimedTurn(
  input: DispatchTurnInput,
  deps: BotTurnDeps,
  deliveryKey: BotDispatchDeliveryKey,
  leaseToken: string,
): Promise<DispatchBotTurnResult> {
  const priorAdmitted = await deps.findAdmittedDelivery(deliveryKey)

  if (priorAdmitted?.kind === 'already_admitted') {
    return await resolveAlreadyAdmitted(deps, deliveryKey, leaseToken, priorAdmitted)
  }
  if (priorAdmitted?.kind === 'in_flight') {
    throw new BotDispatchTransientError('Webhook session delivery is currently in flight')
  }
  if (priorAdmitted?.kind === 'retry_pinned_session') {
    const pinned = await deps.getConversation(priorAdmitted.sessionId)

    if (!pinned?.teamId || pinned.archivedAt) {
      throw new BotDispatchTransientError(
        'Pinned webhook session is unavailable while prior enqueue is unresolved',
      )
    }

    return await runWithSessionClaim({
      input,
      deps,
      deliveryKey,
      leaseToken,
      session: pinned as AgentConversation & { teamId: string },
      pinnedJobId: priorAdmitted.jobId,
    })
  }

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

  return await runWithSessionClaim({
    input,
    deps,
    deliveryKey,
    leaseToken,
    session: ensured.session as AgentConversation & { teamId: string },
  })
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
    if (error instanceof BotDispatchAuthorizationRevokedError) {
      return { dispatched: false, commentNeeded: false, reason: 'actor_denied' }
    }
    if (error instanceof BotDispatchTransientError) throw error
    throw new BotDispatchTransientError(
      error instanceof Error ? error.message : 'Failed to enqueue webhook bot turn',
    )
  }
}
