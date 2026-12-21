import { t } from '../../i18n/index.ts'

export const CHAT_SETTINGS_ENTRY = 'workspace.chat-settings'

export function teamChatKeywords(hasTeam: boolean | undefined): string[] {
  return hasTeam ? [t('Link previews in chat'), t('Maps in chat'), t('Visuals in answers')] : []
}
