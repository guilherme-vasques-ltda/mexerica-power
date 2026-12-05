import { SmilePlus } from 'lucide-react'

import { t } from '../../i18n/index.ts'

import type { ReactionCapabilities } from './contract'
import type { SettingsNavGroup } from '../../views/settings/settingsNav'

export const BOT_REACTIONS_SECTION = 'preferences.botReactions'

/** Adds the bot's reactions and emoji to My preferences when the server offers the switch. */
export function withReactionSettings(
  groups: SettingsNavGroup[],
  capabilities: ReactionCapabilities,
): SettingsNavGroup[] {
  if (!capabilities.botReactionsSetting) return groups

  return groups.map((group) =>
    group.items.some((item) => item.key === 'preferences.instructions')
      ? {
          ...group,
          items: [
            ...group.items,
            {
              key: BOT_REACTIONS_SECTION,
              label: t('Bot reactions and emoji'),
              icon: SmilePlus,
              keywords: [t('Reactions'), t('Emoji'), 'emoji', 'reactions'],
            },
          ],
        }
      : group,
  )
}
