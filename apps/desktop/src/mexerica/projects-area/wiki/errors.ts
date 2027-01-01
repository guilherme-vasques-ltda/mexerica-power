// The Wiki's failures said in words the reader recognizes.
import { t } from '../../../i18n'
import { ProjectBridgeError } from '../project-bridge.ts'

export const isAccessError = (error: unknown) =>
  error instanceof ProjectBridgeError && (error.status === 403 || error.status === 404)

export const isConflictError = (error: unknown) =>
  error instanceof ProjectBridgeError && error.status === 409

export function wikiErrorPhrase(code?: string): string {
  if (code === 'owner_unavailable')
    return t('The person who turned on updates is not available right now.')
  if (code === 'runtime_missing')
    return t('The AI chosen to write the Wiki is not on the computer.')
  if (code === 'runtime_unavailable') return t('The computer is off or unavailable.')
  if (code === 'runtime_unsupported') return t('The AI chosen cannot write the Wiki.')
  if (code === 'repo_unavailable') return t('A repository could not be read.')
  if (code === 'ai_failed' || code === 'outline_empty') return t('The AI could not write the Wiki.')

  return t('The Wiki could not be written.')
}
