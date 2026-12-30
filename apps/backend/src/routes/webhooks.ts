// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { Hono } from 'hono'
import { ObjectId } from 'mongodb'

import { agentTriggers } from '@/lib/agent/trigger-db'
import { evaluatePayloadFilters } from '@/lib/agent/trigger-payload-filter'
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
  acceptWebhookDelivery,
  authenticateWebhookRequest,
  buildWebhookFilterView,
  dropWebhookDelivery,
} from '@/mexerica/webhook-inbound'
import { confirmationWebhook } from '@/mexerica/workflows/confirmation/webhook'
import { takeWebhookDelivery, webhookFireId } from '@/mexerica/webhook-inbound/take-delivery'
import {
  deliveryOutcomeStatus,
  isInvalidJsonBody,
  recordWebhookDelivery,
} from '@/mexerica/webhook-delivery-status'
import { deliverToTrigger, deliveryResponse, refuse } from '@/routes/webhook-delivery'
import { composioWebhookRoutes } from '@/routes/webhooks-composio'

import type { AgentTrigger } from '@/lib/agent/trigger-db'
import type { AwsSnsEnvelope, NormalizedCloudWatchSnsPayload } from '@/lib/aws/sns-webhook'
import type { WebhookDeliveryMeta } from '@/mexerica/webhook-inbound'
import type { DeliveryOutcome } from '@/routes/webhook-delivery'
import type { Context } from 'hono'

export const webhooksRoutes = new Hono()

// Before /:triggerId, which would read `composio` as a Trigger id.
webhooksRoutes.route('/composio', composioWebhookRoutes)

// Public endpoint — no auth middleware. Authenticates against trigger.webhookSecret /
// trigger.webhookSigningSecret via provider HMAC signatures (GitHub, Stripe, Linear,
// Sentry, Standard Webhooks, generic HMAC), GitLab token, Bearer, or legacy
// X-Webhook-Secret / ?secret=.
webhooksRoutes.post('/:triggerId', async (c) => {
  const { triggerId: requestedId } = c.req.param()

  if (!ObjectId.isValid(requestedId)) throw new AppError(404, 'not_found', 'Unknown trigger')

  const trigger = await agentTriggers().findOne({ _id: new ObjectId(requestedId) })

  if (trigger?.triggerType !== 'webhook') {
    throw new AppError(404, 'not_found', 'Unknown trigger')
  }
  // The stored id, not the URL's spelling: replay keys must not change with the hex case.
  const triggerId = trigger._id.toHexString()

  // Authenticate FIRST on raw bytes before JSON.parse so unauthenticated
  // callers cannot probe trigger.enabled or trigger malformed-JSON parsing.
  const verified = await authenticateWebhookRequest(c, trigger)
  let { payload, meta, replayKey } = verified
  const receivedAt = new Date()
  const invalidJson = isInvalidJsonBody(
    verified.rawBody,
    c.req.header('content-type') ?? '',
    verified.snsMessageType,
  )

  if (isAwsSnsRequest({ headerMessageType: verified.snsMessageType, payload })) {
    let snsResult: Awaited<ReturnType<typeof handleAwsSnsDelivery>>

    try {
      snsResult = await handleAwsSnsDelivery(c, {
        triggerId,
        snsMessageType: verified.snsMessageType,
        payload,
        meta,
        replayKey,
      })
    } catch (error) {
      await recordWebhookDelivery(trigger._id, {
        status: 'failed',
        reason: invalidJson ? 'invalid_json' : 'unavailable',
        at: receivedAt,
      })
      throw error
    }

    if (snsResult.response) return snsResult.response
    payload = snsResult.payload
    meta = snsResult.meta
    replayKey = snsResult.replayKey
  }

  if (!trigger.enabled) {
    await recordWebhookDelivery(trigger._id, {
      status: 'paused',
      reason: 'trigger_disabled',
      at: receivedAt,
    })

    return c.json({ ok: false, reason: 'trigger_disabled' }, 200)
  }

  const filterResult = evaluatePayloadFilters(
    buildWebhookFilterView(payload, meta),
    trigger.payloadFilters,
  )

  if (!filterResult.matched) {
    await recordWebhookDelivery(
      trigger._id,
      invalidJson
        ? { status: 'failed', reason: 'invalid_json', at: receivedAt }
        : {
            status: 'filtered',
            reason: filterResult.reason,
            filterPath: filterResult.path,
            at: receivedAt,
          },
    )

    return c.json({ ok: true, skipped: true, reason: 'filtered' }, 200)
  }

  const confirmation = await confirmationWebhook(c, trigger, payload, replayKey, receivedAt)

  if (confirmation) return confirmation

  return deliverWithAntiReplay(c, {
    trigger,
    triggerId,
    payload,
    meta,
    replayKey,
    invalidJson,
    receivedAt,
  })
})

async function handleAwsSnsDelivery(
  c: Context,
  input: {
    triggerId: string
    snsMessageType: string | undefined
    payload: unknown
    meta: WebhookDeliveryMeta
    replayKey: string | undefined
  },
): Promise<{
  response?: Response
  payload: unknown
  meta: WebhookDeliveryMeta
  replayKey?: string
}> {
  const { triggerId, snsMessageType, payload, meta, replayKey } = input

  try {
    const envelope = parseAwsSnsEnvelope(payload)

    if (snsMessageType && snsMessageType !== envelope.Type) {
      throw new AwsSnsValidationError('SNS message type header does not match the signed body')
    }
    await verifyAwsSnsSignature(envelope)

    if (envelope.Type === 'SubscriptionConfirmation') {
      await confirmAwsSnsSubscription(envelope)

      return {
        response: c.json({ ok: true, reason: 'sns_subscription_confirmed' }, 200),
        payload,
        meta,
      }
    }
    if (envelope.Type === 'UnsubscribeConfirmation') {
      return {
        response: c.json({ ok: true, reason: 'sns_unsubscribe_confirmed' }, 200),
        payload,
        meta,
      }
    }
    const alarm = cloudWatchAlarm(envelope)

    if (alarm?.status === 'unknown') {
      return {
        response: c.json({ ok: true, skipped: true, reason: 'unsupported_alarm_state' }, 200),
        payload,
        meta,
      }
    }
    const messageId =
      typeof envelope.MessageId === 'string' && envelope.MessageId.trim()
        ? envelope.MessageId.trim()
        : undefined
    const nextMeta: WebhookDeliveryMeta = {
      ...meta,
      source: 'aws-sns',
    }

    if (!nextMeta.deliveryId && messageId) nextMeta.deliveryId = messageId

    return {
      payload: alarm ?? envelope,
      meta: nextMeta,
      replayKey: messageId ?? replayKey,
    }
  } catch (error) {
    logError('webhook.aws_sns_validation_failed', error, { trigger_id: triggerId })
    if (isAwsSnsValidationError(error)) {
      throw new AppError(401, 'invalid_sns_message', 'AWS SNS message verification failed')
    }
    throw new AppError(
      503,
      'sns_processing_unavailable',
      'AWS SNS message processing is temporarily unavailable',
    )
  }
}

async function deliverWithAntiReplay(
  c: Context,
  input: {
    trigger: AgentTrigger
    triggerId: string
    payload: unknown
    meta: WebhookDeliveryMeta
    replayKey: string | undefined
    invalidJson: boolean
    receivedAt: Date
  },
) {
  const { trigger, triggerId, payload, replayKey, invalidJson, receivedAt } = input
  const taken = await takeWebhookDelivery(trigger, input.meta.source, replayKey)

  if (taken.state === 'duplicate') {
    logEvent('info', 'webhook.replay_ignored', {
      trigger_id: triggerId,
      source: input.meta.source,
      replay_key: replayKey,
    })

    return c.json({ ok: true, skipped: true, reason: 'duplicate' }, 200)
  }
  if (taken.state === 'wait') return refuse(c, taken.retryAfterSeconds, taken.reason)
  const { delivery } = taken
  const meta = delivery ? { ...input.meta, fireId: webhookFireId(delivery) } : input.meta

  let outcome: DeliveryOutcome

  try {
    outcome = await deliverToTrigger(trigger, payload, meta)
  } catch (error) {
    await recordWebhookDelivery(trigger._id, {
      status: 'failed',
      reason: 'unavailable',
      at: receivedAt,
    })
    if (delivery) {
      await dropWebhookDelivery(delivery).catch((releaseError: unknown) => {
        logError('webhook.replay_release_failed', releaseError, { trigger_id: triggerId })
      })
    }
    throw error
  }
  if (delivery) {
    // A failed write here leaves a lease that ends; the retry then finds what was accepted.
    const close = outcome.kind === 'retry' ? dropWebhookDelivery : acceptWebhookDelivery

    await close(delivery).catch((closeError: unknown) => {
      logError('webhook.replay_release_failed', closeError, { trigger_id: triggerId })
    })
  }
  await recordWebhookDelivery(
    trigger._id,
    deliveryOutcomeStatus(outcome, { invalidJson, at: receivedAt }),
  )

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
