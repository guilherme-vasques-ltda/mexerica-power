// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { t } from '../../i18n/index.ts'

import type { AutopilotReasonCode, AutopilotVerdict } from './types.ts'

export function autopilotVerdictLabel(verdict: AutopilotVerdict): string {
  return verdict === 'nudge' ? t('Suggested reply') : t('Needs your decision')
}

export function autopilotReasonLabel(code: AutopilotReasonCode): string {
  switch (code) {
    case 'awaiting_confirmation':
      return t('Waiting for confirmation')
    case 'transient_failure':
      return t('Temporary failure')
    case 'needs_decision':
      return t('Needs a decision')
    case 'completed':
      return t('Already finished')
    case 'unclear':
      return t('Unclear state')
  }
}
