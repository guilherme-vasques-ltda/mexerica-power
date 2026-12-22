import { stillCurrent } from '../account-request.ts'
import { originalPdfTarget } from '../main/local-runtime/index.ts'

import type { SignedIn } from '../account-request.ts'

export type DocumentScope = { teamId: string; chatId: string }
export const validId = (value: unknown): value is string =>
  typeof value === 'string' && /^[A-Za-z0-9_-]{1,128}$/u.test(value)
export const validEngine = (value: unknown): value is string =>
  typeof value === 'string' && /^engine-[a-f0-9-]{36}$/u.test(value)

export function documentTarget(instanceId: string, model: string, scope?: DocumentScope) {
  if (validId(scope?.teamId) && validId(scope.chatId))
    return originalPdfTarget(instanceId, scope.teamId, scope.chatId, model)
}

export function documentContext(
  target: NonNullable<Awaited<ReturnType<typeof originalPdfTarget>>>,
) {
  const { instanceId, team, chat, conversation, sessionEpoch } = target

  return { instanceId, team, chat, conversation, sessionEpoch }
}

export function guarded(page: AbortSignal, account: SignedIn) {
  const signal = AbortSignal.any([page, account.signal])

  return {
    signal,
    check() {
      signal.throwIfAborted()
      stillCurrent(account)
    },
  }
}

export function issue(error: unknown) {
  const code = (error as { code?: unknown } | null)?.code

  return code === 'unsupported' ||
    code === 'invalid_media' ||
    code === 'limit' ||
    code === 'consent_required'
    ? code
    : 'unavailable'
}
