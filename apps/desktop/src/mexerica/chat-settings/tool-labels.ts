import { t } from '../../i18n/index.ts'

/**
 * What the chat shows while a Bot uses a settings tool, in the app's language: never the raw tool
 * name, whatever prefix the runtime gives it.
 */
export function chatSettingsToolLabel(toolName: string): string | null {
  const name = toolName.includes('__') ? toolName.slice(toolName.lastIndexOf('__') + 2) : toolName

  if (name === 'mexerica_settings_read') return t('Reading the Mexerica settings|chat settings')
  if (name === 'mexerica_settings_propose') return t('Preparing a settings change|chat settings')

  return null
}
