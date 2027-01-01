// What the header says about how old the list on screen is.
import { useEffect, useState } from 'react'

import { locale, t } from '../../i18n'

const clock = new Intl.DateTimeFormat(locale, { hour: 'numeric', minute: '2-digit' })

export function useFreshness(updatedAt: number, agentWrites: boolean) {
  const [now, setNow] = useState(() => Date.now())

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 10_000)

    return () => clearInterval(timer)
  }, [])

  if (!updatedAt) return t('Loading…')
  if (!agentWrites) return t('Agent does not write')

  return now - updatedAt < 60_000
    ? t('updated now')
    : t('updated at {time}', { time: clock.format(updatedAt) })
}
