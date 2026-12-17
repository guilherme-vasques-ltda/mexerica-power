import { useEffect, useState } from 'react'

import { t } from '../../i18n'

import { remainingLabel, tickMs } from './countdown'

import type { ComputerWaitRef } from './contract'

/**
 * A held send's line in the queue strip: which computer it waits for and how long is left
 * (MEP-796). The clock only redraws the label; the server alone decides when it expires.
 */
export function ComputerWaitStatus({ wait }: { wait: ComputerWaitRef }) {
  const deadline = Date.parse(wait.expiresAt)
  const [now, setNow] = useState(() => Date.now())
  const left = deadline - now

  useEffect(() => {
    if (left <= 0) return
    const timer = setTimeout(() => setNow(Date.now()), Math.min(tickMs(left), left))

    return () => clearTimeout(timer)
  }, [left])

  const label = wait.runtimeLabel
    ? t('Waiting for {computer} to come back online', { computer: wait.runtimeLabel })
    : t('Waiting for the computer to come back online')

  return (
    <span role="status" title={new Date(wait.serverExpiresAt ?? wait.expiresAt).toLocaleString()}>
      {wait.sending
        ? t('Sending…')
        : left > 0
          ? t('{status} · {time} left · Sends automatically', {
              status: label,
              time: remainingLabel(left),
            })
          : t('The 24-hour wait has ended. Checking…')}
    </span>
  )
}
