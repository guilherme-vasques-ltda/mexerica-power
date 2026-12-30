import { clsx } from 'clsx'

import { locale, t } from '../../i18n'
import { formatWebhookDeliveryTime } from '../webhookDeliveryLabel'

import type { AgentTrigger } from '../../api/agent-trigger-types'

const number = new Intl.NumberFormat(locale)

export function TriggerHeldStatus({
  trigger,
  className,
}: {
  trigger: AgentTrigger
  className?: string
}) {
  const held = trigger.enabled && trigger.heldView

  if (!held || !Number.isSafeInteger(held.count) || held.count <= 0) return null
  const earliest = held.nextEligibleAt
  const time =
    earliest && Date.parse(earliest) > Date.now() ? formatWebhookDeliveryTime(earliest) : undefined

  return (
    <p
      className={clsx(
        'flex flex-wrap items-baseline gap-x-2 text-xs leading-5 text-tertiary',
        className,
      )}
    >
      <span className="inline-flex items-center gap-1.5">
        <span aria-hidden className="size-1.5 shrink-0 rounded-full bg-primary" />
        {t('Waiting at last check · {count}', { count: number.format(held.count) })}
      </span>
      {time && <time dateTime={held.nextEligibleAt}>{t('Could run from {time}', { time })}</time>}
    </p>
  )
}
