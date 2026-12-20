import { clsx } from 'clsx'

import { t } from '../i18n'

import { formatWebhookDeliveryTime, webhookDeliverySummary } from './webhookDeliveryLabel'

import type { AgentTriggerWebhookDelivery } from '../api/agent-trigger-types'

/** Discreet one-line indicator of a webhook Trigger's most recent delivery outcome. */
export function WebhookDeliveryStatus({
  delivery,
  className,
}: {
  delivery: AgentTriggerWebhookDelivery
  className?: string
}) {
  const summary = webhookDeliverySummary(delivery)
  const formattedAt = formatWebhookDeliveryTime(delivery.at)
  const tone = delivery.status === 'failed' ? 'text-status-warning' : 'text-tertiary'

  return (
    <p className={clsx('break-words text-xs leading-5', tone, className)}>
      <span>{t('Last webhook: {summary}', { summary })}</span>
      {formattedAt && (
        <>
          {' · '}
          <time dateTime={delivery.at} className="tabular-nums">
            {formattedAt}
          </time>
        </>
      )}
    </p>
  )
}
