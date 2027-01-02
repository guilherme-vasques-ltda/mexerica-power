import { t } from '../../i18n/index.ts'

import type { AgentTriggerRunAnomaly } from '../../api/agent-trigger-types'

export function triggerAnomalyLabel(
  reason?: AgentTriggerRunAnomaly['reason'],
  readsDrop?: AgentTriggerRunAnomaly['readsDrop'],
) {
  if (reason === 'did-not-run' && readsDrop === 'target_busy')
    return t('Did not start. The conversation was busy.')
  if (reason === 'did-not-run' && readsDrop === 'check_not_standing')
    return t('Did not start. The check or permission was no longer valid.')
  if (reason === 'did-not-run') return t('Did not start')
  if (reason === 'late-window-expired') return t('The report was too late to start.')
  if (reason === 'account-disconnected')
    return t('Did not start because the account was disconnected.')
  if (reason === 'timed-out') return t('Time limit reached')
  if (reason === 'cut-off-after-tools')
    return t('Stopped after using tools. Check what it did before running it again.')

  return t('Reason not recorded')
}
