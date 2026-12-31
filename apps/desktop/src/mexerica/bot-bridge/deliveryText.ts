// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { locale, t } from '../../i18n/index.ts'

import { ago } from './connectionState.ts'

import type { BridgeLink } from '../../../shared/mexerica/bot-bridge'
import type { BridgeState } from './connectionState'

/**
 * A request's furthest proven step. An accepted notice does not prove a visit, a fetch does not
 * prove a person read it and a reply counts once it is saved.
 */
export function deliveryText(
  state: Extract<BridgeState, { kind: 'noticed' | 'fetched' | 'answered' }>,
  now: number,
  service: string,
) {
  switch (state.kind) {
    case 'noticed':
      return t('Notice accepted {time} — {service} has not fetched your message yet', {
        time: ago(state.at, now, locale),
        service,
      })
    case 'fetched':
      return t('{service} fetched your message {time}', {
        service,
        time: ago(state.at, now, locale),
      })
    case 'answered':
      return t('Reply from {service} saved {time}', { service, time: ago(state.at, now, locale) })
  }
}

export function checkInText(at: string | null, now: number) {
  return at
    ? t('Last check-in in this conversation: {time}', { time: ago(at, now, locale) })
    : t('No check-in in this conversation yet')
}

/**
 * The line under the composer for Grok. A saved routine is not proof that a notice went out or
 * that a reply will come, so it only says where the reply lands; the state above carries the
 * proven step.
 */
export function grokHint(bot: Pick<BridgeLink, 'bell'>, state?: BridgeState) {
  if (state?.kind === 'missed')
    return t('Grok did not answer the notice. Ask there: “check my messages on Mexerica”.')
  if (bot.bell?.configured && bot.bell.on)
    return t('Messages are available for Grok to fetch for up to 30 minutes.')

  return t('Grok reads it when you ask there: tell Grok “check my messages on Mexerica”')
}
