import { t } from '../../i18n/index.ts'

/** What the chat shows while a Bot uses a paid Treg tool, in the app's language. */
export function tregToolLabel(tool: string): string | null {
  if (tool === 'treg_call') return t('Use a paid Treg tool')
  if (tool === 'treg_answer') return t('Get a Treg result')

  return null
}
