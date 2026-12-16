import { Hono } from 'hono'
import { ObjectId } from 'mongodb'

import { agentTriggers } from '@/lib/agent/trigger-db'
import { matchesPayloadFilters } from '@/lib/agent/trigger-payload-filter'
import {
  AwsSnsValidationError,
  confirmAwsSnsSubscription,
  isAwsSnsRequest,
  isAwsSnsValidationError,
  normalizeCloudWatchSnsNotification,
  parseAwsSnsEnvelope,
  verifyAwsSnsSignature,
} from '@/lib/aws/sns-webhook'
import { AppError } from '@/lib/errors'
import { logError, logEvent } from '@/lib/observability'
import {
  authenticateWebhookRequest,
  buildWebhookFilterView,
  claimWebhookDelivery,
  releaseWebhookDelivery,
} from '@/mexerica/webhook-inbound'
import { deliverToTrigger, deliveryResponse } from '@/routes/webhook-delivery'
import { composioWebhookRoutes } from '@/routes/webhooks-composio'

import type { AgentTrigger } from '@/lib/agent/trigger-db'
import type { AwsSnsEnvelope, NormalizedCloudWatchSnsPayload } from '@/lib/aws/sns-webhook'
import type { WebhookDeliveryMeta } from '@/mexerica/webhook-inbound'
import type { DeliveryOutcome } from '@/routes/webhook-delivery'
import type { Context } from 'hono'

export const webhooksRoutes = new Hono()

// Before /:triggerId, which would read `composio` as a Trigger id.
webhooksRoutes.route('/composio', composioWebhookRoutes)

// Public endpoint — no auth middleware. Authenticates against trigger.webhookSecret
// via provider HMAC signatures (GitHub, Stripe, Linear, Sentry, Standard Webhooks,
// generic HMAC), GitLab token, Bearer, or legacy X-Webhook-Secret / ?secret=.
webhooksRoutes.post('/:triggerId', async (c) => {
  const { triggerId } = c.req.param()

  if (!ObjectId.isValid(triggerId)) throw new AppError(404, 'not_found', 'Unknown trigger')

  const trigger = await agentTriggers().findOne({ _id: new ObjectId(triggerId) })

  if (trigger?.triggerType !== 'webhook') {
    throw new AppError(404, 'not_found', 'Unknown trigger')
  }

  // Authenticate FIRST on raw bytes before JSON.parse so unauthenticated
  // callers cannot probe trigger.enabled or trigger malformed-JSON parsing.
  const verified = await authenticateWebhookRequest(c, trigger)
  let payload = verified.payload
  const meta = verified.meta
  const { snsMessageType } = verified

  // An SNS subscription is just another sender of this webhook: the secret
  // above authenticates it. The signature proves the message really came from
  // SNS before a SubscribeURL is followed or a CloudWatch alarm is trusted.
  if (isAwsSnsRequest({ headerMessageType: snsMessageType, payload })) {
    try {
      const envelope = parseAwsSnsEnvelope(payload)

      if (snsMessageType && snsMessageType !== envelope.Type) {
        throw new AwsSnsValidationError('SNS message type header does not match the signed body')
      }
      await verifyAwsSnsSignature(envelope)

      if (envelope.Type === 'SubscriptionConfirmation') {
        await confirmAwsSnsSubscription(envelope)

        return c.json({ ok: true, reason: 'sns_subscription_confirmed' }, 200)
      }
      if (envelope.Type === 'UnsubscribeConfirmation') {
        return c.json({ ok: true, reason: 'sns_unsubscribe_confirmed' }, 200)
      }
      const alarm = cloudWatchAlarm(envelope)

      if (alarm?.status === 'unknown') {
        return c.json({ ok: true, skipped: true, reason: 'unsupported_alarm_state' }, 200)
      }
      meta.source = 'aws-sns'
      if (!meta.deliveryId && typeof envelope.MessageId === 'string' && envelope.MessageId.trim()) {
        meta.deliveryId = envelope.MessageId.trim()
      }
      // Any other topic's notification reaches the template as the verified
      // envelope, its own Message left for the conversation to read.
      payload = alarm ?? envelope
    } catch (error) {
      logError('webhook.aws_sns_validation_failed', error, { trigger_id: triggerId })
      if (isAwsSnsValidationError(error)) {
        throw new AppError(401, 'invalid_sns_message', 'AWS SNS message verification failed')
      }
      // SNS retries 5xx responses, but generally treats 4xx as terminal. Keep
      // certificate-fetch and subscription-confirmation outages retryable so a
      // transient network failure cannot silently drop the delivery.
      throw new AppError(
        503,
        'sns_processing_unavailable',
        'AWS SNS message processing is temporarily unavailable',
      )
    }
  }

  if (!trigger.enabled) {
    return c.json({ ok: false, reason: 'trigger_disabled' }, 200)
  }

  if (!matchesPayloadFilters(buildWebhookFilterView(payload, meta), trigger.payloadFilters)) {
    return c.json({ ok: true, skipped: true, reason: 'filtered' }, 200)
  }

  return deliverWithAntiReplay(c, trigger, triggerId, payload, meta)
})

async function deliverWithAntiReplay(
  c: Context,
  trigger: AgentTrigger,
  triggerId: string,
  payload: unknown,
  meta: WebhookDeliveryMeta,
) {
  if (meta.deliveryId) {
    const claim = await claimWebhookDelivery({
      triggerId,
      deliveryId: meta.deliveryId,
      source: meta.source,
    })

    if (claim === 'duplicate') {
      logEvent('info', 'webhook.replay_ignored', {
        trigger_id: triggerId,
        source: meta.source,
        delivery_id: meta.deliveryId,
      })

      return c.json({ ok: true, skipped: true, reason: 'duplicate' }, 200)
    }
  }

  let outcome: DeliveryOutcome

  try {
    outcome = await deliverToTrigger(trigger, payload, meta)
  } catch (error) {
    if (meta.deliveryId) {
      await releaseWebhookDelivery(triggerId, meta.deliveryId).catch((releaseError: unknown) => {
        logError('webhook.replay_release_failed', releaseError, { trigger_id: triggerId })
      })
    }
    throw error
  }

  if (outcome.kind === 'retry' && meta.deliveryId) {
    await releaseWebhookDelivery(triggerId, meta.deliveryId).catch((releaseError: unknown) => {
      logError('webhook.replay_release_failed', releaseError, { trigger_id: triggerId })
    })
  }

  return deliveryResponse(c, outcome)
}

/** A CloudWatch alarm notification normalized for the template, or undefined for any other message. */
function cloudWatchAlarm(envelope: AwsSnsEnvelope): NormalizedCloudWatchSnsPayload | undefined {
  try {
    return normalizeCloudWatchSnsNotification(envelope)
  } catch (error) {
    if (isAwsSnsValidationError(error)) return undefined
    throw error
  }
}
