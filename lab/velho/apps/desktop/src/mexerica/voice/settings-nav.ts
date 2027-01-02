import { AudioLines } from 'lucide-react'

import { t } from '../../i18n/index.ts'
import { addAccountSetting } from '../settings/account-setting.ts'

import type { SettingsNavGroup } from '../../views/settings/settingsNav'
import type { VoiceCapabilities } from './contract'

export const VOICE_SETTINGS_SECTION = 'account.voice'

/** Adds Voice to the account settings when the server offers it, or while a saved key remains. */
export function withVoiceSettings(
  groups: SettingsNavGroup[],
  voice: VoiceCapabilities | null,
  savedKeys = false,
): SettingsNavGroup[] {
  if (!voice && !savedKeys) return groups

  return addAccountSetting(groups, {
    key: VOICE_SETTINGS_SECTION,
    label: t('Voice'),
    icon: AudioLines,
    keywords: [t('Voice call'), t('Read aloud'), 'voice', 'speech'],
  })
}
