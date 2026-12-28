import { requestSettingsSection } from '../settings-link/openSettings'

import { botEditorTarget } from './route'

import type { BotTab } from './route'

/** Opens a Bot's one editor over the current view. Only the id travels: the editor reads the rest. */
export function openBotEditor(bot: string, tab?: BotTab, origin?: HTMLElement) {
  requestSettingsSection(botEditorTarget(bot, tab), undefined, origin)
}
