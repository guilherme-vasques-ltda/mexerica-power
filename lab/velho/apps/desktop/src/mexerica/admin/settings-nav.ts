import { ChartNoAxesCombined } from 'lucide-react'

import { addAccountSetting } from '../settings/account-setting.ts'

import { adminText } from './text.ts'

import type { SettingsNavGroup } from '../../views/settings/settingsNav'

export const MANAGEMENT_SECTION = 'account.management'

/** Adds Management to the Account group, only for an admin of this server. */
export function withManagementSettings(
  groups: SettingsNavGroup[],
  isAdmin: boolean,
): SettingsNavGroup[] {
  if (!isAdmin) return groups

  return addAccountSetting(groups, {
    key: MANAGEMENT_SECTION,
    label: adminText('nav'),
    icon: ChartNoAxesCombined,
    keywords: ['admin', 'management', 'gestão', 'dashboard'],
  })
}
