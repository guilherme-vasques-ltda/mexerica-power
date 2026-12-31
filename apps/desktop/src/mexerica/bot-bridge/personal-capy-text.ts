import { chatTime } from '../../components/sidebar/chat-preview'
import { t } from '../../i18n'

import { capyReason } from './personal-capy-failure'

import type { Reason } from './personal-capy-failure'

export function reasonText(reason: Reason) {
  const service = 'Capy'

  switch (reason) {
    case 'key_refused':
      return t('{service} did not accept the key. Paste a new key.', { service })
    case 'no_access':
      return t('No access in {service}. Check your access there.', { service })
    case 'captain_gone':
      return t('This Captain is no longer available in {service}. Choose another Captain.', {
        service,
      })
    case 'connection_changed':
      return t('The {service} connection changed. Reload to continue.', { service })
    case 'rate_limited':
      return t('Too many requests. Mexerica tries again by itself.')
    case 'unreachable':
      return t('Could not reach {service}. Mexerica tries again by itself.', { service })
    case 'server_unreachable':
      return t('Could not reach the server. Mexerica tries again by itself.')
  }
}

export const lastUpdated = (at: number) =>
  t('Last updated {date}', { date: chatTime(new Date(at).toISOString()) ?? '' })

export function capyErrorText(error: unknown) {
  const reason = capyReason(error)

  return reason ? reasonText(reason) : t('No access')
}
