import { t } from '../../i18n'

import { captainAttention } from './personal-capy-attention'

import type { CaptainAttention } from './personal-capy-attention'
import type { Captain } from './personal-capy-queries'

/** The words for who waits on the person; nothing when the data does not say someone does. */
export function needsYouText(attention: CaptainAttention) {
  if (attention.kind === 'person') return t('Needs you')
  if (attention.kind !== 'crew-person') return undefined

  return attention.count === 1
    ? t('1 job needs you')
    : t('{count} jobs need you', { count: attention.count })
}

export const captainNeedsYou = (captain: Captain) => needsYouText(captainAttention(captain))
