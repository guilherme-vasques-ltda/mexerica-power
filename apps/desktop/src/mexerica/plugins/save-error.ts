// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// The reason a save failed, as the server wrote it (already in the account's language), or
// undefined when the request never got an answer from the server.
import { decideErrorToast, parseAtlasError } from '../../api/errors.ts'

export function saveRefusal(error: unknown): { code?: string; message: string } | undefined {
  const decision = decideErrorToast(error)

  return decision.action === 'show'
    ? { code: parseAtlasError(error).code, message: decision.description }
    : undefined
}
