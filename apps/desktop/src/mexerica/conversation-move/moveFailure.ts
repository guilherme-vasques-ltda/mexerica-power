// Mexerica (MEP-2769): why a move did not happen, in the app's words and never as raw text.
import { decideErrorToast, parseAtlasError } from '../../api/errors'
import { t } from '../../i18n/index.ts'

import { fileMoveReason } from './files'

export const errorCode = (cause: unknown) => parseAtlasError(cause).code

export function moveFailureReason(cause: unknown, destination: string): string {
  if (errorCode(cause) === 'runtime_undo_unavailable')
    return t('This move can no longer be undone.')
  if (errorCode(cause) === 'runtime_offline')
    return t('{name} is not connected. Open Mexerica on it and try again.', { name: destination })
  const files = fileMoveReason(cause, { label: destination })

  if (files) return files
  const shown = decideErrorToast(cause)

  return shown.action === 'show'
    ? shown.description
    : t('The runtime did not accept the move. Check your connection and try again.')
}
