import { Eye } from 'lucide-react'

import {
  Menu,
  MenuContent,
  MenuGroup,
  MenuGroupLabel,
  MenuItem,
  MenuTrigger,
} from '../../components/ui/menu'
import { Tooltip } from '../../components/ui/tooltip'
import { t } from '../../i18n'

import { activityDetailOptions } from './labels'
import { setActivityDetailLevel, useActivityDetailLevel } from './preference'

/** Conversation header menu for choosing how much technical activity is shown. */
export function ActivityDetailMenu() {
  const level = useActivityDetailLevel()
  const options = activityDetailOptions()

  return (
    <Menu>
      <Tooltip content={t('Technical activity')} side="bottom">
        <MenuTrigger
          aria-label={t('Technical activity')}
          data-activity-detail-menu=""
          className="titlebar-no-drag ml-0.5 flex h-7 w-7 flex-shrink-0 items-center justify-center rounded-md text-secondary transition-colors hover:bg-state-hover hover:text-main data-[popup-open]:bg-state-selected data-[popup-open]:text-main motion-reduce:transition-none"
        >
          <Eye className="h-3.5 w-3.5" strokeWidth={1.8} aria-hidden="true" />
        </MenuTrigger>
      </Tooltip>
      <MenuContent align="end" className="w-max min-w-[220px]">
        <MenuGroup>
          <MenuGroupLabel>{t('Technical activity')}</MenuGroupLabel>
          {options.map((option) => (
            <MenuItem
              key={option.value}
              selected={option.value === level}
              onClick={() => setActivityDetailLevel(option.value)}
            >
              {option.label}
            </MenuItem>
          ))}
        </MenuGroup>
      </MenuContent>
    </Menu>
  )
}
