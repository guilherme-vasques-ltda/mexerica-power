import { t } from '../i18n/index.ts'

import type { TriggerExecutionStatus } from '../api/agent-trigger-types'

export function triggerExecutionStatus(status: TriggerExecutionStatus): string {
  switch (status) {
    case 'queued':
      return t('Queued')
    case 'running':
      return t('Running')
    case 'completed':
      return t('Completed')
    case 'failed':
      return t('Failed')
    case 'skipped':
      return t('Skipped')
    case 'cancelled':
      return t('Cancelled')
  }
}
