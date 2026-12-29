// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// How a request for a conversation's model settings ends: too late, refused, or refused for now.
import { parseAtlasError } from '../../api/errors.ts'
import { t } from '../../i18n/index.ts'

export function bounded<T>(promise: Promise<T>, timeoutMs: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout>

  return Promise.race([
    promise,
    new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error('Runtime request timed out')), timeoutMs)
    }),
  ]).finally(() => clearTimeout(timer))
}

/** Whether the server refused a change because a reply is under way. */
export function refusedByReply(error: unknown): boolean {
  const details = parseAtlasError(error).details as { status?: unknown } | null | undefined

  return details?.status === 'busy'
}

/** Only show the server's own refusal. Keep transport failures generic. */
export function writeFailure(error: unknown): string {
  const parsed = parseAtlasError(error)

  if (parsed.code === undefined)
    return t('The change was not confirmed. Checking the current settings.')

  return parsed.message
}
