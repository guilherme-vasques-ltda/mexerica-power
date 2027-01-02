import { locale, t } from '../i18n'

import type {
  AgentTriggerWebhookDelivery,
  AgentTriggerWebhookDeliveryReason,
} from '../api/agent-trigger-types'

const timestampFormat = new Intl.DateTimeFormat(locale, {
  dateStyle: 'short',
  timeStyle: 'short',
})

function filteredSummary(
  reason: AgentTriggerWebhookDeliveryReason | undefined,
  path: string | undefined,
): string {
  if (reason === 'field_missing') {
    return path ? t('Filtered: missing field ({path})', { path }) : t('Filtered: missing field')
  }
  if (reason === 'value_mismatch') {
    return path ? t('Filtered: value mismatch ({path})', { path }) : t('Filtered: value mismatch')
  }

  return t('Filtered')
}

function failedSummary(reason: AgentTriggerWebhookDeliveryReason | undefined): string {
  if (reason === 'invalid_secret') return t('Invalid secret')
  if (reason === 'invalid_json') return t('Invalid JSON')
  if (reason === 'rate_limited') return t('Rate limited')

  return t('Delivery failed')
}

/** Translates a Trigger's compact `lastWebhookDelivery` into one concise label. */
export function webhookDeliverySummary(delivery: AgentTriggerWebhookDelivery): string {
  const trimmed = delivery.filterPath?.trim()
  const path = trimmed && trimmed.length > 0 ? trimmed : undefined

  switch (delivery.status) {
    case 'filtered':
      return filteredSummary(delivery.reason, path)
    case 'held':
      if (delivery.reason === 'needs_review') return t('Held for your review')

      return delivery.reason === 'invalid_json'
        ? t('Held (minimum interval, invalid JSON)')
        : t('Held (minimum interval)')
    case 'paused':
      return delivery.reason === 'trigger_disabled' ? t('Disabled') : t('Paused')
    case 'failed':
      return failedSummary(delivery.reason)
    case 'fired':
      return delivery.reason === 'invalid_json' ? t('Fired (invalid JSON)') : t('Fired')
  }
}

/** Formats `delivery.at` for display, returning undefined when absent or invalid. */
export function formatWebhookDeliveryTime(at: string | undefined): string | undefined {
  if (!at) return undefined
  const date = new Date(at)

  if (Number.isNaN(date.getTime())) return undefined

  return timestampFormat.format(date)
}
