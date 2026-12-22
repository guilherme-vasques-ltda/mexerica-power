import { t } from '../../i18n/index.ts'

import type { BergaAttempt, BergaUntilEnd } from './step-types.ts'

export function untilEndLabel(end: BergaUntilEnd): string {
  switch (end) {
    case 'met':
      return t('The checks passed.')
    case 'attempts':
      return t('The checks still fail after the last allowed attempt.')
    case 'time':
      return t('The time limit ended before the checks passed.')
    case 'cost':
      return t('The cost limit was reached before the checks passed.')
    case 'cost_unknown':
      return t('The cost could not be measured, so no other attempt was started.')
    case 'unreadable':
      return t('The checks on GitHub could not be read.')
    case 'cancelled':
      return t('Stopped in the task. It does not start again by itself.')
    case 'gave_up':
      return t('The Bot stopped and needs your guidance.')
  }
}

export function checkLabel(state: NonNullable<BergaAttempt['check']>['state']): string {
  switch (state) {
    case 'passed':
      return t('Checks passed')
    case 'failed':
      return t('Checks failed')
    case 'pending':
      return t('Checks not finished')
  }
}
