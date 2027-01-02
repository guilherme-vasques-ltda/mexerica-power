import { Smartphone } from 'lucide-react'

import { t } from '../../i18n/index.ts'

import type { SettingsNavGroup } from '../../views/settings/settingsNav'

export const DEVICE_APPS_SECTION = 'device.deviceApps'

export function withDeviceAppsSettings(groups: SettingsNavGroup[]): SettingsNavGroup[] {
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
              keywords: [t('This computer'), 'Calendar', 'Reminders', 'Notes', 'Contacts'],
            },
          ],
        }
      : group,
  )
}
