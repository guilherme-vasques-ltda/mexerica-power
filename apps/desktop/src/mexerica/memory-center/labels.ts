// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { t } from '../../i18n'

import type { Governance } from './contract'

export function memoryOriginLabel(value: Governance['origin']) {
  return { saved: t('Saved'), legacy: t('Legacy'), human: t('Human'), review: t('Reviews') }[value]
}
