import { MoreHorizontal } from 'lucide-react'

import { IconButton } from '../../components/ui/icon-button'
import { Menu, MenuContent, MenuTrigger } from '../../components/ui/menu'
import { t } from '../../i18n'

import { useSectionPlace } from './sectionArranging'
import { SectionMoveItems } from './SectionMoveItems'

/** The menu of a section that has nothing else to offer but its place. */
export function SectionMoveMenu({ name }: { name: string }) {
  if (!useSectionPlace()) return null

  return (
    <Menu>
      <MenuTrigger
        render={
          <IconButton
            label={t('Move {name}', { name })}
            size="sm"
            icon={<MoreHorizontal strokeWidth={1.8} />}
          />
        }
      />
      <MenuContent align="end">
        <SectionMoveItems />
      </MenuContent>
    </Menu>
  )
}
