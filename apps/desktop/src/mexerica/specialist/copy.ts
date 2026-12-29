import { t } from '../../i18n'

import type { SpecialistSuggestion } from './contract'

export function specialistReason(reason: SpecialistSuggestion['reason']) {
  if (reason === 'sales') return t('Their role covers sales and negotiation.')
  if (reason === 'scheduling') return t('Their role covers scheduling.')

  return t('Their role covers billing.')
}
