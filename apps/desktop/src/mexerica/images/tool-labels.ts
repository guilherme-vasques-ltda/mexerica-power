import { t } from '../../i18n/index.ts'

/** What the chat shows while a Bot asks for an image or uses the fal.ai key, in the app's language. */
export function imageToolLabel(tool: string): string | null {
  if (tool === 'image_create') return t('Ask to create an image')

  return tool === 'fal_key_use' ? t('Use your fal.ai key') : null
}
