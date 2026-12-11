import { Smartphone } from 'lucide-react'

import { t } from '../../i18n/index.ts'
import { isMac } from '../../lib/platform.ts'

import type { SettingsNavGroup } from '../../views/settings/settingsNav'

export const DEVICE_APPS_SECTION = 'device.deviceApps'

/** Adds Device apps to This computer, on a Mac only: it lists what a Bot may do with this Mac's apps. */
export function withDeviceAppsSettings(
  groups: SettingsNavGroup[],
  mac: boolean = isMac,
): SettingsNavGroup[] {
  if (!mac) return groups

  return groups.map((group) =>
    group.items.some((item) => item.key === 'device.localExec')
      ? {
          ...group,
          items: [
            ...group.items,
            {
              key: DEVICE_APPS_SECTION,
              label: t('Device apps'),
              icon: Smartphone,
              keywords: [t('This Mac'), 'Calendar', 'Reminders', 'Notes', 'Contacts'],
            },
          ],
        }
      : group,
  )
}
