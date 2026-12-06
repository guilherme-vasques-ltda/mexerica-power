import { parseAtlasError } from '../api/errors.ts'
import { t } from '../i18n/index.ts'

import { isNotConfiguredCode } from './native-readiness.ts'
import { voiceErrorText } from './voice/live-call-errors.ts'
import { transcriptionErrorText } from './voice/transcription-text.ts'

/**
 * The text an error toast shows. The backend writes its messages in English; a code that
 * has a translation shows it in the app's language, and any other keeps the backend's text.
 */
export function localizedServerError(code: string | undefined, message: string): string {
  if (isNotConfiguredCode(code)) return t('This service is not active here yet.')
  if (code === 'disposable_email_not_allowed')
    return t('Temporary email addresses are not accepted. Use another email address.')

  return transcriptionErrorText(code) ?? voiceErrorText(code, message) ?? message
}

/** The line a failed request shows inside a form or dialog, never the raw text the IPC layer wraps. */
export function errorLine(e: unknown): string {
  const { code, message } = parseAtlasError(e)
  const line = localizedServerError(code, message).replace(
    /^Error invoking remote method '[^']+':\s*(Error:\s*)?/i,
    '',
  )

  return line.includes('__ATLAS_API_ERROR__') ? t('Something went wrong') : line
}
