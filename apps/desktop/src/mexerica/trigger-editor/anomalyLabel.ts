import { t } from '../../i18n/index.ts'

import type { AgentTriggerRunAnomaly } from '../../api/agent-trigger-types'

export function triggerAnomalyLabel(reason?: AgentTriggerRunAnomaly['reason']) {
  if (reason === 'did-not-run') return t('Did not start')
  if (reason === 'timed-out') return t('Time limit reached')
  if (reason === 'cut-off-after-tools')
    return t('Stopped after using tools. Check what it did before running it again.')

  return t('Reason not recorded')
}
