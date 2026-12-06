import { t } from '../i18n/index.ts'

import { transcriptionErrorText } from './voice/transcription-text.ts'
import { voiceErrorText } from './voice/live-call-errors.ts'

/**
 * The text an error toast shows. The backend writes its messages in English; a code that
 * has a translation shows it in the app's language, and any other keeps the backend's text.
 */
export function localizedServerError(code: string | undefined, message: string): string {
  if (code === 'disposable_email_not_allowed')
    return t('Temporary email addresses are not accepted. Use another email address.')

  return transcriptionErrorText(code) ?? voiceErrorText(code, message) ?? message
}
