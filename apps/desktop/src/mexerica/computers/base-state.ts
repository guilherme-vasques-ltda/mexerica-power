import { t } from '../../i18n'

import type { CloudBase } from './cloud-work'

export function baseState(base: CloudBase) {
  if (base.starting) return t('Starting…')
  if (base.state === 'on') return t('Online')

  return base.failed ? t('Could not turn on') : t('Asleep')
}
