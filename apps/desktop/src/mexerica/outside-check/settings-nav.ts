import { ScanEye } from 'lucide-react'

import { t } from '../../i18n/index.ts'

import type { SettingsNavGroup } from '../../views/settings/settingsNav'

export const OUTSIDE_CHECK_SECTION = 'account.outsideCheck'

/** Adds the check of outside text to the account settings when the server offers it. */
export function withOutsideCheckSettings(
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
              key: OUTSIDE_CHECK_SECTION,
              label: t('Hidden order check'),
              icon: ScanEye,
              keywords: ['Gemini', 'Google', 'OpenAI', 'prompt injection'],
            },
          ],
        }
      : group,
  )
}
