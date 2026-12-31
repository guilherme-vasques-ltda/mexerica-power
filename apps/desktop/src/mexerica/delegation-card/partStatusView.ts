import { Ban, Clock } from 'lucide-react'

import { t } from '../../i18n'
import { STATUSES } from '../work-tree/workStatusView'

import type { PartStatus } from './delegation'

/** The work tree's words and icons, plus those of a part that has not run or will not. */
export const PART_STATUSES = {
  ...STATUSES,
  queued: { Icon: Clock, tone: 'text-tertiary', label: () => t('Queued') },
  stopped: { Icon: Ban, tone: 'text-tertiary', label: () => t('Stopped') },
  skipped: { Icon: Ban, tone: 'text-tertiary', label: () => t('Skipped') },
}

/** Only what asks for the person is coloured in words. */
export function wordTone(status: PartStatus): string {
  if (status === 'waiting') return 'font-semibold text-status-attention'

  return status === 'failed' || status === 'blocked'
    ? 'font-semibold text-status-danger'
    : 'text-secondary'
}
