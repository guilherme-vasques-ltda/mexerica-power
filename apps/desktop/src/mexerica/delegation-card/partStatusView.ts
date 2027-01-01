import { Ban } from 'lucide-react'

import { t } from '../../i18n'
import { STATUSES } from '../work-tree/workStatusView'

import type { PartStatus } from './delegation'

/** The work tree's words and icons, plus that of a part that will not run. */
export const PART_STATUSES = {
  ...STATUSES,
  skipped: { Icon: Ban, tone: 'text-tertiary', label: () => t('Skipped') },
}

/** Only what asks for the person is coloured in words. */
export function wordTone(status: PartStatus): string {
  if (status === 'waiting') return 'font-semibold text-status-attention'

  return status === 'failed' || status === 'blocked'
    ? 'font-semibold text-status-danger'
    : 'text-secondary'
}
