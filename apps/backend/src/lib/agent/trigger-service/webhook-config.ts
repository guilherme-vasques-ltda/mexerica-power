import { encryptWebhookSecret } from '@/lib/byos/secrets'
import { AppError } from '@/lib/errors'

import {
  parseWebhookAuthMode,
  parseWebhookSigningSecret,
  supportsWebhookSigningSecret,
} from '@/mexerica/webhook-inbound'

import type { EncryptedSecret } from '@/lib/byos/secrets'
import type { AgentTrigger, TriggerType, WebhookAuthMode } from '../trigger-db'

export function resolveCreateWebhookConfig(input: {
  triggerType: TriggerType
  webhookAuthMode?: WebhookAuthMode
  webhookSigningSecret?: string
}): { webhookAuthMode?: WebhookAuthMode; webhookSigningSecret?: EncryptedSecret } {
  const webhookAuthMode =
    input.webhookAuthMode !== undefined
      ? parseWebhookAuthMode(input.triggerType, input.webhookAuthMode)
      : undefined
  const rawSigningSecret =
    input.webhookSigningSecret !== undefined
      ? parseWebhookSigningSecret(input.triggerType, webhookAuthMode, input.webhookSigningSecret)
      : undefined

  if (rawSigningSecret === null) {
    throw new AppError(
      400,
      'invalid_webhook_signing_secret',
      'webhookSigningSecret must be a string',
    )
  }

  return {
    ...(webhookAuthMode ? { webhookAuthMode } : {}),
    ...(rawSigningSecret ? { webhookSigningSecret: encryptWebhookSecret(rawSigningSecret) } : {}),
  }
}

export function resolveUpdateWebhookConfig(
  trigger: AgentTrigger,
  patch: { webhookAuthMode?: WebhookAuthMode; webhookSigningSecret?: string | null },
): {
  nextWebhookAuthMode?: WebhookAuthMode
  webhookAuthModeChanged: boolean
  sealedSigningSecret?: EncryptedSecret
  webhookSigningSecretCleared: boolean
  webhookSigningSecretChanged: boolean
  reason?: string
} {
  const nextWebhookAuthMode =
    patch.webhookAuthMode !== undefined
      ? parseWebhookAuthMode(trigger.triggerType, patch.webhookAuthMode)
      : trigger.webhookAuthMode

  if (
    nextWebhookAuthMode === 'auto' &&
    trigger.webhookAuthMode &&
    trigger.webhookAuthMode !== 'auto'
  ) {
    throw new AppError(
      400,
      'invalid_webhook_auth_mode',
      'Cannot downgrade a pinned webhookAuthMode back to "auto"',
    )
  }

  const parsedSigningSecret =
    patch.webhookSigningSecret !== undefined
      ? parseWebhookSigningSecret(
          trigger.triggerType,
          nextWebhookAuthMode,
          patch.webhookSigningSecret,
        )
      : undefined
  const clearStaleSigningSecret =
    parsedSigningSecret === undefined &&
    Boolean(trigger.webhookSigningSecret) &&
    !supportsWebhookSigningSecret(nextWebhookAuthMode)
  const webhookSigningSecretSet = typeof parsedSigningSecret === 'string'
  const webhookSigningSecretCleared =
    (parsedSigningSecret === null && Boolean(trigger.webhookSigningSecret)) ||
    clearStaleSigningSecret
  const webhookSigningSecretChanged = webhookSigningSecretSet || webhookSigningSecretCleared
  const sealedSigningSecret = webhookSigningSecretSet
    ? encryptWebhookSecret(parsedSigningSecret)
    : undefined

  let reason: string | undefined

  if (webhookSigningSecretSet) reason = 'webhook_signing_secret_updated'
  else if (webhookSigningSecretCleared) reason = 'webhook_signing_secret_cleared'

  return {
    nextWebhookAuthMode,
    webhookAuthModeChanged: nextWebhookAuthMode !== trigger.webhookAuthMode,
    sealedSigningSecret,
    webhookSigningSecretCleared,
    webhookSigningSecretChanged,
    reason,
  }
}
