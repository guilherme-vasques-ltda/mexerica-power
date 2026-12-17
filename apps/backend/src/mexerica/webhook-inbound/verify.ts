import { decryptWebhookSecret } from '@/lib/byos/secrets'
import { AppError } from '@/lib/errors'
import { logError } from '@/lib/observability'

import { isTimestampWithinWindow, parseFlexibleTimestampSeconds, sha256Hex } from './crypto'
import { parseProviderChallenge, resolveAuthScheme, verifyProviderChallenge } from './providers'
import { MAX_WEBHOOK_BODY_BYTES, parseWebhookPayload, readRawWebhookBody } from './raw-body'

import type { AuthScheme, ProviderChallenge } from './providers'
import type { VerifiedWebhookRequest, WebhookAuthMode, WebhookDeliveryMeta } from './types'
import type { EncryptedSecret } from '@/lib/byos/secrets'
import type { Context } from 'hono'

export type WebhookTriggerAuthTarget = {
  webhookSecret?: string
  webhookSigningSecret?: EncryptedSecret | string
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

/**
 * Only IDs covered by the cryptographic signature are trusted as replay keys.
 * Unsigned delivery headers (e.g. X-GitHub-Delivery, Linear-Delivery,
 * Sentry-Hook-ID, X-Delivery-Id) fall back to the signed body hash so an
 * attacker cannot bypass anti-replay by swapping or omitting headers.
 */
function resolveReplayKey(
  c: Context,
  scheme: AuthScheme,
  challenge: ProviderChallenge,
  payload: unknown,
  rawBody: Uint8Array,
): string | undefined {
  switch (scheme) {
    case 'stripe': {
      const signedId = payloadField(payload, 'id')

      if (signedId) return signedId

      return challenge.kind === 'timestamped-v1'
        ? `sig:${challenge.timestamp}:${sha256Hex(rawBody)}`
        : `body:${sha256Hex(rawBody)}`
    }
    case 'standard-webhooks':
      return firstHeader(c, ['webhook-id']) ?? `body:${sha256Hex(rawBody)}`
    case 'hmac':
      return challenge.kind === 'timestamped-v1'
        ? `sig:${challenge.timestamp}:${sha256Hex(rawBody)}`
        : `body:${sha256Hex(rawBody)}`
    case 'github':
    case 'linear':
    case 'sentry':
      return `body:${sha256Hex(rawBody)}`
    case 'secret':
    case 'bearer':
    case 'gitlab':
      return undefined
  }
}

function resolveHmacSecret(trigger: WebhookTriggerAuthTarget): string | undefined {
  const { webhookSigningSecret, webhookSecret } = trigger

  if (!webhookSigningSecret) return webhookSecret
  if (typeof webhookSigningSecret === 'string') return webhookSigningSecret

  try {
    return decryptWebhookSecret(webhookSigningSecret)
  } catch (error) {
    logError('webhook.signing_secret_decrypt_failed', error)
    throw new AppError(
      503,
      'webhook_signing_unavailable',
      'Webhook signature verification is temporarily unavailable',
    )
  }
}

export async function authenticateWebhookRequest(
  c: Context,
  trigger: WebhookTriggerAuthTarget,
  options: AuthenticateWebhookOptions = {},
): Promise<VerifiedWebhookRequest> {
  const staticSecret = trigger.webhookSecret

  if (!staticSecret) {
    throw new AppError(401, 'invalid_secret', 'Webhook secret missing or incorrect')
  }

  const mode: WebhookAuthMode = trigger.webhookAuthMode ?? 'auto'
  const scheme = resolveAuthScheme(c, mode)
  const nowMs = options.nowMs ?? Date.now()
  const challenge = parseProviderChallenge(c, scheme, staticSecret, mode, nowMs)
  const hmacSecret = challenge.kind === 'static' ? staticSecret : resolveHmacSecret(trigger)

  if (!hmacSecret) {
    throw new AppError(401, 'invalid_secret', 'Webhook secret missing or incorrect')
  }

  const rawBody = await readRawWebhookBody(c, options.maxBodyBytes ?? MAX_WEBHOOK_BODY_BYTES)

  verifyProviderChallenge(challenge, hmacSecret, rawBody)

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
    replayKey: resolveReplayKey(c, scheme, challenge, payload, rawBody),
    ...(snsMessageType ? { snsMessageType } : {}),
  }
}
