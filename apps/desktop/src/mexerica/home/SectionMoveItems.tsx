import { MenuItem } from '../../components/ui/menu'
import { t } from '../../i18n'

import { useSectionPlace } from './sectionArranging'

/** "Move up" and "Move down" in a section's menu: what dragging does, without a pointer. */
export function SectionMoveItems() {
  const place = useSectionPlace()

  if (!place) return null

  return (
    <>
      <MenuItem disabled={!place.canMoveUp} onClick={() => place.move(-1)}>
        {t('Move up')}
      </MenuItem>
      <MenuItem disabled={!place.canMoveDown} onClick={() => place.move(1)}>
        {t('Move down')}
      </MenuItem>
    </>
  )
}
