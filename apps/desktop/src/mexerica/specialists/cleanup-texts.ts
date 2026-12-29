import { t } from '../../i18n/index.ts'

import { maintenanceText, sizeOf } from './texts.ts'

import type { Cleanup, CleanupResult } from '../../../shared/mexerica/disk-cleanup.ts'
import type { DiskAreaId, DiskItem } from '../../../shared/mexerica/disk-space.ts'

const STAYED: Record<Exclude<CleanupResult, 'removed'>, (name: string) => string> = {
  partly: (name) => t('{name}: part of it was in use or changed, so it stayed.', { name }),
  open: (name) => t('{name}: a program is using it, so it stayed.', { name }),
  changed: (name) => t('{name}: it changed after the list was made, so it stayed.', { name }),
  unknown: (name) => t('{name}: could not be checked, so it stayed.', { name }),
  failed: (name) => t('{name}: could not be removed completely.', { name }),
}

const names = (ids: DiskAreaId[]) => ids.map((id) => maintenanceText.area(id)).join(', ')

export const cleanupText = {
  free: (bytes: number) => t('Free up to {size}', { size: sizeOf(bytes) }),
  mark: (id: DiskAreaId) => t('Mark {name} to remove', { name: maintenanceText.area(id) }),
  /** Only when it is less than the whole area, whose size is already on the row. */
  part: (item: DiskItem, ready: number) =>
    ready < item.bytes * 0.9
      ? t('Unused for more than 5 days: up to {size}', { size: sizeOf(ready) })
      : undefined,
  there: (name: string) => t('To free space, open this window on {name}.', { name }),
  removing: () => t('Removing what you approved. Keep Mexerica open.'),
  removed: ({ items }: Cleanup) => {
    const gone = items.flatMap(({ id, result }) =>
      result === 'removed' || result === 'partly' ? [id] : [],
    )

    return gone.length > 0
      ? t('Removed: {names}', { names: names(gone) })
      : t('Nothing was removed.')
  },
  space: ({ freeBefore, freeAfter }: Cleanup) =>
    t('Free space: {before} before, {after} after.', {
      before: sizeOf(freeBefore),
      after: sizeOf(freeAfter),
    }),
  stayed: ({ items }: Cleanup) =>
    items.flatMap(({ id, result }) =>
      result === 'removed' ? [] : [STAYED[result](maintenanceText.area(id))],
    ),
  failed: () => t('Could not remove it. Look again and try once more.'),
}
