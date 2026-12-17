import { createHash } from 'node:crypto'

import { getConversationBySessionId } from '@/lib/agent/db'
import { resourceCredentialAllowed } from '@/lib/agent/session-resource-lookup'

import { canActorDispatchBot, resolveVerifiedActorUserId } from './auth'
import { hasAcceptedDeliveryForSession } from './idempotency'

import type { AgentConversation } from '@/lib/agent/db'
import type { SessionResource } from '@/lib/agent/session-resources'

export type ResourceWakeOptions = {
  /** Skip every linked-session wakeup for this delivery (e.g. ambiguous team or denied sender). */
  skipAll?: boolean
  /** Specific sessions already handled or explicitly denied by bot-dispatch for this delivery. */
  skipSessionIds?: ReadonlySet<string>
}

/**
 * Canonical per-(deliveryId, sessionId) message ID shared between GitHub
 * bot-dispatch and generic resource wakeups so both paths deduplicate identically
 * even if authorization changes between redeliveries.
 */
export function canonicalGithubDeliveryMessageId(sessionId: string, deliveryId: string): string {
  return createHash('sha256')
    .update(JSON.stringify(['github-delivery', deliveryId, sessionId]))
    .digest('hex')
}

export function githubResourceMessageId(
  sessionId: string,
  resourceId: string,
  deliveryId: string,
  ciId?: string,
): string {
  if (!ciId) return canonicalGithubDeliveryMessageId(sessionId, deliveryId)

  return createHash('sha256')
    .update(JSON.stringify([sessionId, resourceId, ciId]))
    .digest('hex')
}

function extractGithubSenderId(payload: unknown): string | null {
  if (!payload || typeof payload !== 'object') return null
  const sender = (payload as { sender?: { id?: unknown } }).sender

  return typeof sender?.id === 'number' && Number.isInteger(sender.id) && sender.id > 0
    ? String(sender.id)
    : null
}

async function resolveBotParent(
  conversation: AgentConversation,
): Promise<AgentConversation | null> {
  if (typeof conversation.avatar === 'string') return conversation
  if (!conversation.parentSessionId) return null
  const parent = await getConversationBySessionId(conversation.parentSessionId)

  if (parent && typeof parent.avatar === 'string') return parent

  return conversation.webhookDispatched ? conversation : null
}

export type ResourceWakeContext = {
  deliveryId: string
  hasHumanActor: boolean
  payload: unknown
  options?: ResourceWakeOptions
}

function isBotRelatedConversation(conversation: AgentConversation): boolean {
  if (conversation.webhookDispatched === true) return true
  if (conversation.parentSessionId) return true

  return typeof conversation.avatar === 'string'
}

/**
 * Enforce identical deduplication and Bot/actor/integration authorization on
 * `routeResourceWebhook` so a denied Bot dispatch or a redelivery after auth
 * revocation can never bypass `dispatchGithubBotWebhook`.
 */
export async function shouldSkipGithubResourceWake(
  conversation: AgentConversation,
  resource: SessionResource,
  ctx: ResourceWakeContext,
): Promise<boolean> {
  const { deliveryId, hasHumanActor, payload, options } = ctx

  if (options?.skipAll || options?.skipSessionIds?.has(conversation.sessionId)) return true
  if (!isBotRelatedConversation(conversation)) return false
  if (await hasAcceptedDeliveryForSession('github', deliveryId, conversation.sessionId)) {
    return true
  }
  if (!hasHumanActor) return false

  const bot = await resolveBotParent(conversation)

  if (!bot) return false
  if (!conversation.teamId) return true

  const senderId = extractGithubSenderId(payload)
  const verifiedActorUserId = senderId
    ? await resolveVerifiedActorUserId({
        provider: 'github',
        providerUserId: senderId,
        teamId: conversation.teamId,
      })
    : null

  if (!verifiedActorUserId || !canActorDispatchBot({ bot, verifiedActorUserId })) return true

  return !(await resourceCredentialAllowed(conversation, resource, verifiedActorUserId))
}
