// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { useEffect, useState } from 'react'

import { locale, t } from '../../i18n'

import { ago } from './connectionState'

import type { StatusDotTone } from '../../components/ui/status-dot'
import type { BridgeState } from './connectionState'

/** Re-reads the clock every 30 s, so "2 min ago" keeps moving while the chat is open. */
export function useNow() {
  const [now, setNow] = useState(() => Date.now())

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 30_000)

    return () => window.clearInterval(timer)
  }, [])

  return now
}

export function stateText(state: BridgeState, now: number) {
  switch (state.kind) {
    case 'paused':
      return t('External Bot paused')
    case 'expired':
      return t('Connection expired — connect again')
    case 'setup':
      return t('Not connected in Grok yet')
    case 'waiting':
      return t('Connected — waiting for Grok to fetch your message')
    case 'rung':
      return t('Grok was notified {time} — waiting for it to come', {
        time: ago(state.at, now, locale),
      })
    case 'missed':
      return t('We notified Grok and it did not come')
    case 'seen':
      return t('Last contact from Grok: {time}', { time: ago(state.at, now, locale) })
    case 'unknown':
      return t('Connected to Grok')
  }
}

export function stateTone(state: BridgeState): StatusDotTone {
  if (state.kind === 'expired' || state.kind === 'setup' || state.kind === 'missed')
    return 'warning'

  return state.kind === 'paused' ? 'unread' : 'running'
}
