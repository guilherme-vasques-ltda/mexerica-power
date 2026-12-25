import type { SettingsNavGroup } from '../../views/settings/settingsNav'

/** Adds one item at the end of the account group of the settings. */
export function addAccountSetting(
  groups: SettingsNavGroup[],
  item: SettingsNavGroup['items'][number],
): SettingsNavGroup[] {
  return groups.map((group) =>
    group.items.some((entry) => entry.key === 'account.profile')
      ? { ...group, items: [...group.items, item] }
      : group,
  )
}
