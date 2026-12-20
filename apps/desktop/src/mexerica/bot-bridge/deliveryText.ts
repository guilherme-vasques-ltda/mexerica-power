// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { locale, t } from '../../i18n/index.ts'

import { ago } from './connectionState.ts'

import type { BridgeState } from './connectionState'

/**
 * A request's furthest proven step, the same words for Grok and Muse: an accepted notice is not a
 * visit, a fetch is not a person reading, and a reply counts once it is saved.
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
