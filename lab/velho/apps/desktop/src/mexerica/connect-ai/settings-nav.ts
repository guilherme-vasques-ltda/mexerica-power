import { KeyRound } from 'lucide-react'

import { t } from '../../i18n/index.ts'

import type { SettingsNavGroup } from '../../views/settings/settingsNav'

export const CONNECT_AI_SECTION = 'device.connectAi'

/** Adds Connect your AI to This computer: the cards add runtimes on this computer only. */
export function withConnectAiSettings(groups: SettingsNavGroup[]): SettingsNavGroup[] {
  return groups.map((group) =>
    group.items.some((item) => item.key === 'device.localExec')
      ? {
          ...group,
          items: [
            {
              key: CONNECT_AI_SECTION,
              label: t('Connect your AI'),
              icon: KeyRound,
              keywords: ['Maritaca', 'Fireworks', 'Kimi', 'GLM', 'OpenRouter', t('API key')],
            },
            ...group.items,
          ],
        }
      : group,
  )
}
