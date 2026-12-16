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

export type WebhookSource = Exclude<WebhookAuthMode, 'auto'> | 'aws-sns'

export type WebhookDeliveryMeta = {
  source: WebhookSource
  event?: string
  deliveryId?: string
}

export type VerifiedWebhookRequest = {
  rawBody: Uint8Array
  payload: unknown
  meta: WebhookDeliveryMeta
  snsMessageType?: string
}

const MODE_SET = new Set<string>(WEBHOOK_AUTH_MODES)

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
