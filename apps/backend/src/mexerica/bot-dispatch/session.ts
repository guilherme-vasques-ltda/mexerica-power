import { createHash } from 'node:crypto'

import { startConversationTurn } from '@/lib/agent/conversation-turn'
import { systemSender } from '@/lib/agent/message-metadata'
import { resourceCredentialAllowed } from '@/lib/agent/session-resource-lookup'
import { logError, logEvent } from '@/lib/observability'

import { canActorDispatchBot } from './auth'
import {
  BotDispatchTransientError,
  claimBotDispatchDelivery,
  markBotDispatchConfirmed,
  markBotDispatchDispatched,
  releaseBotDispatchDelivery,
} from './idempotency'
import { ensureBotWorkSession } from './work-session'

import type {
  BotDispatchDeliveryKey,
  BotDispatchProvider,
  ClaimDeliveryOutcome,
} from './idempotency'
import type { SessionResourceDraft } from './work-session'
import type { AgentConversation } from '@/lib/agent/db'
import type { SessionResource } from '@/lib/agent/session-resources'

export { buildExternalWebhookPrompt, MAX_TOTAL_PROMPT_CHARS } from './prompt'
export { ensureBotWorkSession, listTeamBots } from './work-session'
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
  claimDelivery: (
    key: BotDispatchDeliveryKey & { teamId: string; ownerId: string },
  ) => Promise<ClaimDeliveryOutcome>
  releaseDelivery: (key: BotDispatchDeliveryKey) => Promise<void>
  markDispatched: (key: BotDispatchDeliveryKey, sessionId: string) => Promise<void>
  markConfirmed: (key: BotDispatchDeliveryKey, commentId?: string) => Promise<void>
  ensureLinkedSession: (
    bot: AgentConversation,
    resource: SessionResourceDraft,
    sessionTitle: string,
    firstMessage: string,
  ) => Promise<AgentConversation | null>
  startTurn: typeof startConversationTurn
}

const defaultTurnDeps: BotTurnDeps = {
  checkCredentialAllowed: (bot, resource, actorId) =>
    resourceCredentialAllowed(bot, resource, actorId),
  claimDelivery: claimBotDispatchDelivery,
  releaseDelivery: releaseBotDispatchDelivery,
  markDispatched: markBotDispatchDispatched,
  markConfirmed: markBotDispatchConfirmed,
  ensureLinkedSession: ensureBotWorkSession,
  startTurn: startConversationTurn,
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
  requireVerifiedActor: boolean
  sessionTitle: string
  promptText: string
  deps?: Partial<BotTurnDeps>
}

async function authorizeTurnDispatch(
  input: DispatchTurnInput,
  deps: BotTurnDeps,
): Promise<DispatchBotTurnResult | null> {
  if (
    !canActorDispatchBot({
      bot: input.bot,
      verifiedActorUserId: input.verifiedActorUserId,
      requireVerifiedActor: input.requireVerifiedActor,
    })
  ) {
    logEvent('warn', 'mexerica.bot_dispatch.bot_actor_denied', {
      provider: input.provider,
      bot_session_id: input.bot.sessionId,
      team_id: input.bot.teamId,
    })

    return { dispatched: false, commentNeeded: false, reason: 'actor_denied' }
  }
  const actorId = input.verifiedActorUserId ?? input.bot.userId
  const allowed = await deps.checkCredentialAllowed(
    input.bot,
    { provider: input.resource.provider, integrationId: input.resource.integrationId },
    actorId,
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

export async function dispatchTurnToBot(input: DispatchTurnInput): Promise<DispatchBotTurnResult> {
  const deps: BotTurnDeps = { ...defaultTurnDeps, ...input.deps }
  const denied = await authorizeTurnDispatch(input, deps)

  if (denied) return denied
  const teamId = input.bot.teamId

  if (!teamId) return { dispatched: false, commentNeeded: false, reason: 'session_unavailable' }
  const deliveryKey: BotDispatchDeliveryKey = {
    provider: input.provider,
    deliveryId: input.deliveryId,
    resourceKey: input.resourceKey,
    botId: input.bot.sessionId,
  }
  const claim = await deps.claimDelivery({
    ...deliveryKey,
    teamId,
    ownerId: input.bot.userId,
  })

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
    const session = await deps.ensureLinkedSession(
      input.bot,
      input.resource,
      input.sessionTitle,
      input.promptText,
    )

    if (!session?.teamId) {
      await deps.releaseDelivery(deliveryKey).catch(ignoreNonFatalError)

      return { dispatched: false, commentNeeded: false, reason: 'session_unavailable' }
    }
    const messageId = createHash('sha256')
      .update(
        JSON.stringify([
          'mexerica-bot-dispatch',
          input.provider,
          input.deliveryId,
          session.sessionId,
          input.bot.sessionId,
        ]),
      )
      .digest('hex')
    const senderName = input.provider === 'github' ? 'GitHub Webhook' : 'Linear Webhook'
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
      systemSender(`mexerica-webhook:${input.provider}`, senderName, input.resource.url),
    )

    void run.catch((error: unknown) => {
      logError('mexerica.bot_dispatch.turn_run_failed', error, {
        provider: input.provider,
        session_id: session.sessionId,
        bot_session_id: input.bot.sessionId,
      })
    })
    await deps.markDispatched(deliveryKey, session.sessionId)

    return {
      dispatched: true,
      sessionId: session.sessionId,
      handledSessionId: session.sessionId,
      commentNeeded: true,
    }
  } catch (error) {
    await deps.releaseDelivery(deliveryKey).catch(ignoreNonFatalError)
    if (error instanceof BotDispatchTransientError) throw error
    throw new BotDispatchTransientError(
      error instanceof Error ? error.message : 'Failed to enqueue webhook bot turn',
    )
  }
}
