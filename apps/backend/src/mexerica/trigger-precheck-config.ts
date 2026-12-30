import { AppError } from '@/lib/errors'

import { precheckUrlReason } from './trigger-precheck-http'

import type { TriggerPrecheck } from './trigger-precheck-http'
import type { TriggerType } from '@/lib/agent/trigger-db'

/** Validates and normalizes `precheck` on trigger creation and update. */
export function parseTriggerPrecheck(triggerType: TriggerType, raw: unknown): TriggerPrecheck {
  if (triggerType !== 'cron')
    throw new AppError(400, 'invalid_request', 'precheck is only valid for cron triggers')
  if (!raw || typeof raw !== 'object' || Array.isArray(raw))
    throw new AppError(400, 'invalid_request', 'precheck must be an object with kind and url')
  const record = raw as Record<string, unknown>
  const unknownKeys = Object.keys(record).filter(
    (key) => key !== 'kind' && key !== 'url' && key !== 'watchPage',
  )

  if (unknownKeys.length > 0)
    throw new AppError(400, 'invalid_request', `Unknown precheck field: ${String(unknownKeys[0])}`)
  if (record.kind !== 'http')
    throw new AppError(400, 'invalid_request', 'precheck.kind must be "http"')
  if (typeof record.url !== 'string')
    throw new AppError(400, 'invalid_request', 'precheck.url must be a string')
  if (record.watchPage !== undefined && record.watchPage !== true)
    throw new AppError(400, 'invalid_request', 'precheck.watchPage must be true when present')
  const reason = precheckUrlReason(record.url)

  if (reason) throw new AppError(400, 'invalid_request', reason)

  return {
    kind: 'http',
    url: new URL(record.url.trim()).href,
    ...(record.watchPage === true ? { watchPage: true } : {}),
  }
}
export function assertPageWatchIsOnlyCheck(
  precheck: TriggerPrecheck | undefined,
  otherCheck: unknown,
) {
  if (precheck?.watchPage && otherCheck)
    throw new AppError(400, 'invalid_request', 'Choose one check for the scheduled automation')
}
