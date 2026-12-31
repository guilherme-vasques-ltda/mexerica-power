import { CreditCard } from 'lucide-react'

import { MenuItem } from '../../components/ui/menu'
import { t } from '../../i18n'
import { requestSettingsSection } from '../settings-link/openSettings'

/** The team's plan and credits, in Settings. */
export function PlanMenuItem() {
  return (
    <MenuItem
      icon={<CreditCard className="h-3.5 w-3.5" />}
      onClick={() => requestSettingsSection('workspace.billing')}
    >
      {t('Plan and usage')}
    </MenuItem>
  )
}
