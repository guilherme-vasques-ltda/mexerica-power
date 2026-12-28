import { t } from '../../i18n'
import type { Mode } from '../../../shared/mexerica/mail-follow-ups'

export function modeLabel(mode: Mode) {
  if (mode === 'mine') return t('Your reply')

  return mode === 'approval' ? t('Waiting for approval') : t('Waiting for a response')
}
