import { AppError } from '@/lib/errors'

export const WEBHOOK_AUTH_MODES = [
  'auto',
  'secret',
  'bearer',
  'github',
  'stripe',
  'linear',
  'sentry',
  'gitlab',
  'standard-webhooks',
  'hmac',
] as const

export type WebhookAuthMode = (typeof WEBHOOK_AUTH_MODES)[number]

export const WEBHOOK_SIGNING_SECRET_MODES = [
  'stripe',
  'linear',
  'sentry',
  'standard-webhooks',
  'hmac',
] as const

export type WebhookSource = Exclude<WebhookAuthMode, 'auto'> | 'aws-sns'

export type WebhookDeliveryMeta = {
  source: WebhookSource
  event?: string
  deliveryId?: string
  /** The same for every try of one delivery, so a retry never runs it twice. */
  fireId?: string
}

export type VerifiedWebhookRequest = {
  rawBody: Uint8Array
  payload: unknown
  meta: WebhookDeliveryMeta
  replayKey?: string
  snsMessageType?: string
}

const MODE_SET = new Set<string>(WEBHOOK_AUTH_MODES)
const SIGNING_SECRET_MODE_SET = new Set<string>(WEBHOOK_SIGNING_SECRET_MODES)
const MAX_SIGNING_SECRET_LENGTH = 512

export function supportsWebhookSigningSecret(mode: WebhookAuthMode | undefined): boolean {
  return mode !== undefined && SIGNING_SECRET_MODE_SET.has(mode)
}

export function parseWebhookAuthMode(triggerType: string, value: unknown): WebhookAuthMode {
  if (triggerType !== 'webhook') {
    throw new AppError(
      400,
      'invalid_webhook_auth_mode',
      'webhookAuthMode is only valid for webhook triggers',
    )
  }
  if (typeof value !== 'string' || !MODE_SET.has(value)) {
    throw new AppError(
      400,
      'invalid_webhook_auth_mode',
      `webhookAuthMode must be one of: ${WEBHOOK_AUTH_MODES.join(', ')}`,
    )
  }

  return value as WebhookAuthMode
}

export function parseWebhookSigningSecret(
  triggerType: string,
  authMode: WebhookAuthMode | undefined,
  value: unknown,
): string | null {
  if (triggerType !== 'webhook') {
    throw new AppError(
      400,
      'invalid_webhook_signing_secret',
      'webhookSigningSecret is only valid for webhook triggers',
    )
  }
  if (value === null) return null
  if (!supportsWebhookSigningSecret(authMode)) {
    throw new AppError(
      400,
      'invalid_webhook_signing_secret',
      `webhookSigningSecret is only valid when webhookAuthMode is one of: ${WEBHOOK_SIGNING_SECRET_MODES.join(', ')}`,
    )
  }
  if (typeof value !== 'string' || !value.trim() || value.length > MAX_SIGNING_SECRET_LENGTH) {
    throw new AppError(
      400,
      'invalid_webhook_signing_secret',
      `webhookSigningSecret must be a non-empty string of at most ${String(MAX_SIGNING_SECRET_LENGTH)} characters`,
    )
  }

  return value.trim()
}
