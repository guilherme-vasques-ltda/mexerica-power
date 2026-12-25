import { Image } from 'lucide-react'

import { t } from '../../i18n/index.ts'
import { addAccountSetting } from '../settings/account-setting.ts'

import type { SettingsNavGroup } from '../../views/settings/settingsNav'

export const IMAGE_SETTINGS_SECTION = 'account.images'

/** Adds Image creation to the account settings when the server offers it. */
export function withImageSettings(
  groups: SettingsNavGroup[],
  offered: boolean,
): SettingsNavGroup[] {
  if (!offered) return groups

  return addAccountSetting(groups, {
    key: IMAGE_SETTINGS_SECTION,
    label: t('Image creation'),
    icon: Image,
    keywords: ['fal.ai', 'FLUX', 'images', 'picture'],
  })
}
