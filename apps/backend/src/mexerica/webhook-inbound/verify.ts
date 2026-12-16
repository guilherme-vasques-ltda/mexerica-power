import { AppError } from '@/lib/errors'

import { isTimestampWithinWindow, parseFlexibleTimestampSeconds } from './crypto'
import { precheckWebhookAuth, resolveAuthScheme, verifyWebhookSignatureBytes } from './providers'
import { MAX_WEBHOOK_BODY_BYTES, parseWebhookPayload, readRawWebhookBody } from './raw-body'

import type { AuthScheme } from './providers'
import type { VerifiedWebhookRequest, WebhookAuthMode, WebhookDeliveryMeta } from './types'
import type { Context } from 'hono'

export type WebhookTriggerAuthTarget = {
  webhookSecret?: string
  webhookAuthMode?: WebhookAuthMode
}

export type AuthenticateWebhookOptions = {
  maxBodyBytes?: number
  nowMs?: number
}

function nonEmpty(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() ? value.trim() : undefined
}

function firstHeader(c: Context, names: readonly string[]): string | undefined {
  for (const name of names) {
    const value = nonEmpty(c.req.header(name))

    if (value) return value
  }

  return undefined
}

function payloadField(payload: unknown, key: string): string | undefined {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return undefined
  if (!Object.hasOwn(payload, key)) return undefined

  return nonEmpty((payload as Record<string, unknown>)[key])
}

function validateLinearPayloadTimestamp(
  payload: unknown,
  mode: WebhookAuthMode,
  nowMs: number,
): void {
  const hasTimestamp =
    payload !== null &&
    typeof payload === 'object' &&
    !Array.isArray(payload) &&
    Object.hasOwn(payload, 'webhookTimestamp') &&
    (payload as Record<string, unknown>).webhookTimestamp !== undefined

  if (!hasTimestamp) {
    if (mode === 'linear') {
      throw new AppError(401, 'stale_webhook', 'Linear webhookTimestamp is missing')
    }

    return
  }

  const rawTs = (payload as Record<string, unknown>).webhookTimestamp
  const seconds = parseFlexibleTimestampSeconds(rawTs)

  if (seconds === null || !isTimestampWithinWindow(seconds, nowMs)) {
    throw new AppError(
      401,
      'stale_webhook',
      'Linear webhookTimestamp is outside the allowed window',
    )
  }
}

const GENERIC_EVENT_HEADERS = ['X-Webhook-Event', 'X-Event-Type'] as const
const GENERIC_DELIVERY_HEADERS = [
  'X-Delivery-Id',
  'X-Webhook-Id',
  'Webhook-Id',
  'Idempotency-Key',
  'X-Request-Id',
] as const

function extractWebhookMeta(c: Context, scheme: AuthScheme, payload: unknown): WebhookDeliveryMeta {
  const extractors: Record<AuthScheme, () => WebhookDeliveryMeta> = {
    github: () => ({
      source: 'github',
      event: firstHeader(c, ['X-GitHub-Event']),
      deliveryId: firstHeader(c, ['X-GitHub-Delivery']),
    }),
    stripe: () => ({
      source: 'stripe',
      event: payloadField(payload, 'type'),
      deliveryId: payloadField(payload, 'id') ?? firstHeader(c, ['Idempotency-Key']),
    }),
    linear: () => ({
      source: 'linear',
      event: firstHeader(c, ['Linear-Event']) ?? payloadField(payload, 'type'),
      deliveryId: firstHeader(c, ['Linear-Delivery']),
    }),
    sentry: () => ({
      source: 'sentry',
      event: firstHeader(c, ['Sentry-Hook-Resource']),
      deliveryId: firstHeader(c, ['Request-ID', 'Sentry-Hook-ID']),
    }),
    gitlab: () => ({
      source: 'gitlab',
      event:
        firstHeader(c, ['X-Gitlab-Event']) ??
        payloadField(payload, 'object_kind') ??
        payloadField(payload, 'event_name'),
      deliveryId: firstHeader(c, [
        'X-Gitlab-Event-UUID',
        'X-Gitlab-Webhook-UUID',
        'Idempotency-Key',
      ]),
    }),
    'standard-webhooks': () => ({
      source: 'standard-webhooks',
      event: payloadField(payload, 'type') ?? payloadField(payload, 'event'),
      deliveryId: firstHeader(c, ['webhook-id']),
    }),
    hmac: () => ({
      source: 'hmac',
      event:
        firstHeader(c, GENERIC_EVENT_HEADERS) ??
        payloadField(payload, 'event') ??
        payloadField(payload, 'type'),
      deliveryId: firstHeader(c, GENERIC_DELIVERY_HEADERS),
    }),
    bearer: () => ({
      source: 'bearer',
      event: firstHeader(c, GENERIC_EVENT_HEADERS),
      deliveryId: firstHeader(c, GENERIC_DELIVERY_HEADERS),
    }),
    secret: () => ({
      source: 'secret',
      event: firstHeader(c, GENERIC_EVENT_HEADERS),
      deliveryId: firstHeader(c, GENERIC_DELIVERY_HEADERS),
    }),
  }

  return extractors[scheme]()
}

export async function authenticateWebhookRequest(
  c: Context,
  trigger: WebhookTriggerAuthTarget,
  options: AuthenticateWebhookOptions = {},
): Promise<VerifiedWebhookRequest> {
  const secret = trigger.webhookSecret

  if (!secret) {
    throw new AppError(401, 'invalid_secret', 'Webhook secret missing or incorrect')
  }

  const mode: WebhookAuthMode = trigger.webhookAuthMode ?? 'auto'
  const scheme = resolveAuthScheme(c, mode)

  precheckWebhookAuth(c, scheme, secret, mode)

  const rawBody = await readRawWebhookBody(c, options.maxBodyBytes ?? MAX_WEBHOOK_BODY_BYTES)
  const nowMs = options.nowMs ?? Date.now()

  verifyWebhookSignatureBytes(c, scheme, secret, rawBody, { mode, nowMs })

  const contentType = c.req.header('content-type') ?? ''
  const snsMessageType = c.req.header('x-amz-sns-message-type')
  const payload = parseWebhookPayload(rawBody, contentType, snsMessageType)

  if (scheme === 'linear') {
    validateLinearPayloadTimestamp(payload, mode, nowMs)
  }

  return {
    rawBody,
    payload,
    meta: extractWebhookMeta(c, scheme, payload),
    ...(snsMessageType ? { snsMessageType } : {}),
  }
}
