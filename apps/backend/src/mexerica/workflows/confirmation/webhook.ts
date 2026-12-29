import { config } from '@/config'
import { recordWebhookDelivery } from '@/mexerica/webhook-delivery-status'

import { CONFIRMATION_TYPE, confirmationNotice } from './model'
import { receiveConfirmation } from './receive'

import type { AgentTrigger } from '@/lib/agent/trigger-db'
import type { Context } from 'hono'

/** Reached only after the existing webhook route authenticates and filters the raw body. */
export async function confirmationWebhook(
  c: Context,
  trigger: AgentTrigger,
  payload: unknown,
  replayKey: string | undefined,
  receivedAt: Date,
) {
  if (
    !payload ||
    typeof payload !== 'object' ||
    !('type' in payload) ||
    payload.type !== CONFIRMATION_TYPE
  )
    return null

  const notice = confirmationNotice.safeParse(payload)
  const reason =
    config.mexericaWorkflows && config.mexericaWorkflowConfirmations && notice.success && replayKey
      ? await receiveConfirmation(trigger, notice.data, receivedAt)
      : 'unavailable'

  await recordWebhookDelivery(trigger._id, {
    status: reason === 'unavailable' ? 'failed' : 'held',
    ...(reason === 'unavailable'
      ? { reason: 'unavailable' }
      : reason === 'received' || reason === 'duplicate'
        ? {}
        : { reason: 'needs_review' }),
    at: receivedAt,
  })

  return c.json({ ok: reason !== 'unavailable', reason }, 200)
}
