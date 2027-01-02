// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { useEffect, useState } from 'react'

import { locale, t } from '../../i18n'

import { ago } from './connectionState'
import { checkInText, deliveryText } from './deliveryText'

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
    case 'checked-in':
      return checkInText(state.at, now)
    case 'noticed':
    case 'fetched':
    case 'answered':
      return deliveryText(state, now, 'Grok')
    case 'paused':
      return t('External Bot paused')
    case 'expired':
      return t('Connection expired — connect again')
    case 'setup':
      return t('Not connected in Grok yet')
    case 'waiting':
      return t('Connected — waiting for Grok to fetch your message')
    case 'rung':
      return t('Waiting for Grok (notified {time})', { time: ago(state.at, now, locale) })
    case 'missed':
      return t('Grok did not answer the notice')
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
