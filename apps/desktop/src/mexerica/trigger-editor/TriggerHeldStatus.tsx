import { clsx } from 'clsx'
import { useEffect, useState } from 'react'

import { locale, t } from '../../i18n'
import { formatWebhookDeliveryTime } from '../webhookDeliveryLabel'

import type { AgentTrigger } from '../../api/agent-trigger-types'

const number = new Intl.NumberFormat(locale)

function NextOpportunity({ at, label }: { at: string; label: string }) {
  const deadline = Date.parse(at)
  const [expired, setExpired] = useState(() => deadline <= Date.now())

  useEffect(() => {
    if (expired) return
    const timer = setTimeout(() => setExpired(true), Math.max(0, deadline - Date.now()))

    return () => clearTimeout(timer)
  }, [deadline, expired])

  return expired ? null : <time dateTime={at}>{t('Could run from {time}', { time: label })}</time>
}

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
  const time = formatWebhookDeliveryTime(earliest)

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
      {earliest && time && <NextOpportunity key={earliest} at={earliest} label={time} />}
    </p>
  )
}
