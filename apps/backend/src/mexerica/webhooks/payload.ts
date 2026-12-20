import { sanitizeWebhookNotificationParams } from '@/mexerica/webhooks/subscriptions'

import type { TeamWebhook, WebhookDelivery, WebhookEvent } from '@/lib/webhooks/store'

/** Reads the session's latest notification as `principal`; `sessionNotification` from routes/mcp, passed in to keep this module below the routes layer. */
export type ReadSessionNotification = (
  sessionId: string,
  userId: string,
  teamId?: string,
) => Promise<{ id: string; notification: { params: Record<string, unknown> } } | null>

const STATUS_EVENTS: Partial<Record<string, WebhookEvent>> = {
  completed: 'session.turn.completed',
  failed: 'session.turn.failed',
  waiting_for_input: 'session.input_required',
}

/** Builds and sanitizes the outbound JSON payload for `delivery`, or returns a skip reason. */
export async function buildWebhookDeliveryPayload(
  hook: TeamWebhook,
  delivery: WebhookDelivery,
  principal: string,
  sessionNotification: ReadSessionNotification,
): Promise<{ type: WebhookEvent; stateHash: string; body: string } | string> {
  const state = await sessionNotification(delivery.sessionId, principal, hook.teamId)

  if (!state) return 'The endpoint creator cannot read this session.'
  const params = sanitizeWebhookNotificationParams(state.notification.params)
  const type = delivery.hint ?? STATUS_EVENTS[String(params.status)]

  if (!type) return 'The session is still running.'
  if (!hook.events.includes(type)) return 'Not subscribed.'

  return {
    type,
    stateHash: state.id,
    body: JSON.stringify({
      id: delivery._id,
      type,
      created_at: delivery.createdAt.toISOString(),
      team_id: hook.teamId,
      data: {
        ...params,
        next: {
          check: { action: 'check', tool: 'nuphos_check', session_id: delivery.sessionId },
          reply: { action: 'reply', tool: 'nuphos_ask', session_id: delivery.sessionId },
        },
      },
    }),
  }
}
