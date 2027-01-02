import { t } from '../../i18n'

import type { FollowUpCard } from '../../../shared/mexerica/mail-follow-ups'

export function draftFor(item: FollowUpCard) {
  if (item.state !== 'pending' || item.mode === 'mine') return

  return item.mode === 'approval' && item.reference
    ? t('Hi, could you confirm whether you approve #{number}?', { number: item.reference })
    : t('Hi, could you reply to this message?')
}
