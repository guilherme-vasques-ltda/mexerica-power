import type { WebhookDeliveryMeta } from './types'

/**
 * Exposes webhook metadata (`source`, `event`, `deliveryId`) for payload filters
 * both at the top level (without overwriting own keys on `payload`) and under
 * `webhook.*`, without mutating the original payload object.
 */
export function buildWebhookFilterView(payload: unknown, meta: WebhookDeliveryMeta): unknown {
  const webhookMeta: Record<string, string> = {
    source: meta.source,
    ...(meta.event !== undefined ? { event: meta.event } : {}),
    ...(meta.deliveryId !== undefined ? { deliveryId: meta.deliveryId } : {}),
  }

  if (payload !== null && typeof payload === 'object' && !Array.isArray(payload)) {
    const record = payload as Record<string, unknown>
    const existingWebhook =
      typeof record.webhook === 'object' &&
      record.webhook !== null &&
      !Array.isArray(record.webhook)
        ? (record.webhook as Record<string, unknown>)
        : undefined

    return {
      ...webhookMeta,
      ...record,
      webhook: existingWebhook ? { ...webhookMeta, ...existingWebhook } : webhookMeta,
    }
  }

  return {
    ...webhookMeta,
    webhook: webhookMeta,
  }
}
