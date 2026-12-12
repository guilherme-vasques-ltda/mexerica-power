import { TowerControl } from 'lucide-react'

import { t } from '../../i18n/index.ts'

import { BERGA_TOWER_PAGE } from './page.ts'

export const BERGA_TOWER_NAV_ITEM = {
  key: BERGA_TOWER_PAGE,
  label: t('Control tower'),
  icon: TowerControl,
}
