import { getReadableConversation } from '@/lib/agent/db'
import { generalAccessOf, isBot, isParticipant } from '@/lib/agent/db/access'
import { getTeamMembership } from '@/lib/identity'

import { DEFAULT_WEBHOOK_SCOPE } from './subscriptions'

import type { NuphosTeamMember } from '@/lib/identity/types'
import type { TeamWebhook, WebhookDelivery } from '@/lib/webhooks/store'

export type DeliveryAuthResult = { ok: true; principal: string } | { ok: false; reason: string }

/** Returns the team administrator whose read scope governs deliveries for `hook`. */
export function effectiveWebhookPrincipal(
  hook: Pick<TeamWebhook, 'createdBy' | 'authorizedBy'>,
): string {
  return hook.authorizedBy ?? hook.createdBy
}

/**
 * Revalidates endpoint state, team ownership, scope, subscription, admin role, and session
 * read access in `hook.teamId` before any attempt (first delivery or retry).
 * Team-wide deliveries (`via === 'team'`) strictly exclude private sessions and Bots,
 * even when owned by the authorizing administrator.
 */
export async function authorizeWebhookDelivery(
  hook: TeamWebhook,
  delivery: WebhookDelivery,
): Promise<DeliveryAuthResult> {
  if (!hook.enabled) return { ok: false, reason: 'The endpoint is disabled.' }
  if (hook.teamId !== delivery.teamId) {
    return { ok: false, reason: 'The endpoint does not belong to this team.' }
  }
  if (delivery.via === 'team' && (hook.scope ?? DEFAULT_WEBHOOK_SCOPE) !== 'team') {
    return { ok: false, reason: 'The endpoint is no longer team-wide.' }
  }
  if (delivery.type && !hook.events.includes(delivery.type)) {
    return { ok: false, reason: 'Not subscribed.' }
  }
  const principal = effectiveWebhookPrincipal(hook)
  const membership = await getTeamMembership(principal, hook.teamId)

  if (membership?.role !== 'ADMINISTRATOR') {
    return { ok: false, reason: 'The endpoint creator is no longer a team administrator.' }
  }
  const conversation = await getReadableConversation(delivery.sessionId, principal, hook.teamId)

  if (!conversation) {
    return { ok: false, reason: 'The endpoint creator cannot read this session.' }
  }
  if (
    delivery.via === 'team' &&
    (isBot(conversation) ||
      (generalAccessOf(conversation) === 'none' && !isParticipant(conversation, principal)))
  ) {
    return {
      ok: false,
      reason: 'Private sessions and Bots are excluded from team-wide webhooks.',
    }
  }

  return { ok: true, principal }
}

/** Summarizes whether the endpoint's authorizing administrator still holds an active admin role. */
export function summarizeWebhookAuthorization(
  hook: Pick<TeamWebhook, 'createdBy' | 'authorizedBy'>,
  members: Pick<NuphosTeamMember, 'id' | 'role'>[],
): boolean {
  const principal = effectiveWebhookPrincipal(hook)

  return members.some((member) => member.id === principal && member.role === 'ADMINISTRATOR')
}
