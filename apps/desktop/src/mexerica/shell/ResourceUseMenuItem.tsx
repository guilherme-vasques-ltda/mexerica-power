import { Activity } from 'lucide-react'

import { MenuItem } from '../../components/ui/menu'
import { t } from '../../i18n'

/** Bot resource use in the profile menu, above Stats. */
export function ResourceUseMenuItem({ onOpen }: { onOpen: () => void }) {
  return (
    <MenuItem icon={<Activity className="h-3.5 w-3.5" />} onClick={onOpen}>
      {t('Bot resource use')}
    </MenuItem>
  )
}
