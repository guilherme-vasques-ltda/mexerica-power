import { t } from '../../i18n/index.ts'

/** What the chat shows while a Bot asks for an image, in the app's language. */
export const imageToolLabel = (tool: string): string | null =>
  tool === 'image_create' ? t('Ask to create an image') : null
