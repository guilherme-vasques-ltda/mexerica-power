import { Hono } from 'hono'

import { AppError } from '@/lib/errors'
import { handleRecallEvent } from '@/lib/meetings/meetings'
import { recallConfig } from '@/lib/meetings/recall'
import {
  fallbackDeliveryId,
  verifyByokRecallWebhook,
  verifyRecallSignature,
} from '@/lib/meetings/webhook-auth'
import { logError } from '@/lib/observability'

import type { RecallEvent } from '@/lib/meetings/meetings'

export const meetingsRoutes = new Hono()

function parseEvent(body: string): RecallEvent {
  try {
    return JSON.parse(body) as RecallEvent
  } catch {
    throw new AppError(400, 'invalid_payload', 'Webhook body is not valid JSON')
  }
}

// Recall retries a slow answer, so the speech is posted after the 200.
meetingsRoutes.post('/recall/webhook', async (c) => {
  const body = await c.req.text()
  const bindingId = c.req.query('bindingId')
  const botToken = c.req.query('botToken')

  // Path A (MEP-831): BYOK per-bot webhook token — no dashboard webhookSecret required.
  if (bindingId !== undefined || botToken !== undefined) {
    const event = parseEvent(body)
    const botId = event.data?.bot?.id
    const verified = await verifyByokRecallWebhook({ botId, bindingId, botToken })

    if (!verified || !botId)
      throw new AppError(401, 'invalid_signature', 'Recall BYOK webhook verification failed')
    const id = c.req.header('webhook-id') || fallbackDeliveryId(botId, body)

    void handleRecallEvent(id, event).catch((error: unknown) => {
      logError('meeting.webhook_failed', error, { event: event.event })
    })

    return c.body(null, 200)
  }

  // Path B: Global server ('ours') Recall account — Standard Webhooks HMAC signature.
  const { webhookSecret } = recallConfig()
  const id = c.req.header('webhook-id')
  const signed = verifyRecallSignature(
    webhookSecret,
    {
      id,
      timestamp: c.req.header('webhook-timestamp'),
      signature: c.req.header('webhook-signature'),
    },
    body,
  )

  if (!signed || !id)
    throw new AppError(401, 'invalid_signature', 'Recall webhook signature verification failed')
  const event = parseEvent(body)

  void handleRecallEvent(id, event).catch((error: unknown) => {
    logError('meeting.webhook_failed', error, { event: event.event })
  })

  return c.body(null, 200)
})
