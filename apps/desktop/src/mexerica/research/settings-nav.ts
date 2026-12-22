import { Globe } from 'lucide-react'

import { t } from '../../i18n/index.ts'

import type { SettingsNavGroup } from '../../views/settings/settingsNav'

export const RESEARCH_SETTINGS_SECTION = 'account.research'

/** Adds Web research to the account settings when the server offers it. */
export function withResearchSettings(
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
              key: RESEARCH_SETTINGS_SECTION,
              label: t('Web research'),
              icon: Globe,
              keywords: ['Exa', 'Firecrawl', 'web search', 'research'],
            },
          ],
        }
      : group,
  )
}
