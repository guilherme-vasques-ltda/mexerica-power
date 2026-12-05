import { AudioLines } from 'lucide-react'

import { t } from '../../i18n/index.ts'

import type { VoiceCapabilities } from './contract'
import type { SettingsNavGroup } from '../../views/settings/settingsNav'

export const VOICE_SETTINGS_SECTION = 'account.voice'

/** Adds Voice to the account settings, only when the server offers it. */
export function withVoiceSettings(
  groups: SettingsNavGroup[],
  voice: VoiceCapabilities | null,
): SettingsNavGroup[] {
  if (!voice) return groups

  return groups.map((group) =>
    group.items.some((item) => item.key === 'account.profile')
      ? {
          ...group,
          items: [
            ...group.items,
            {
              key: VOICE_SETTINGS_SECTION,
              label: t('Voice'),
              icon: AudioLines,
              keywords: [t('Voice call'), t('Read aloud'), 'voice', 'speech'],
            },
          ],
        }
      : group,
  )
}
