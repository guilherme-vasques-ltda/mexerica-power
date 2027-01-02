import { MenuItem } from '../../components/ui/menu'
import { t } from '../../i18n'
import { StatsIcon } from '../icons/RailIcons'

import type { SidebarStatsButtonProps } from '../../components/sidebar/SidebarStatsButton'

/** Stats in the profile menu, between the accounts and Settings: it opens the team's Stats page. */
export function StatsMenuItem({ onSelect }: Pick<SidebarStatsButtonProps, 'onSelect'>) {
  return (
    <MenuItem icon={<StatsIcon className="h-3.5 w-3.5" />} onClick={() => onSelect('team.home')}>
      {t('Stats')}
    </MenuItem>
  )
}
