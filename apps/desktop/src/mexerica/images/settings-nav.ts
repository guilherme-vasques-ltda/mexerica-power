import { Image } from 'lucide-react'

import { t } from '../../i18n/index.ts'

import type { SettingsNavGroup } from '../../views/settings/settingsNav'

export const IMAGE_SETTINGS_SECTION = 'account.images'

/** Adds Image creation to the account settings when the server offers it. */
export function withImageSettings(
  groups: SettingsNavGroup[],
  offered: boolean,
): SettingsNavGroup[] {
  if (!offered) return groups

  return groups.map((group) =>
    group.items.some((item) => item.key === 'account.profile')
      ? {
          ...group,
          items: [
            ...group.items,
            {
              key: IMAGE_SETTINGS_SECTION,
              label: t('Image creation'),
              icon: Image,
              keywords: ['fal.ai', 'FLUX', 'images', 'picture'],
            },
          ],
        }
      : group,
  )
}
