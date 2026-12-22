// One-time checks (MEP-1554): the limits and the request a person or a Bot makes. Pure: no storage.
import { AppError } from '@/lib/errors'
import { stripInvisibleChars } from '@/mexerica/invisible-chars'

const MINUTE = 60_000
const DAY = 24 * 60 * MINUTE

export const MAX_LABEL = 120
/** The sweep needs time to see the check before it is due. */
export const MIN_LEAD_MS = 30_000
export const MAX_LEAD_MS = 90 * DAY
/** A check this late (the server was down) is not run any more: it answers another moment. */
export const MAX_LATE_MS = DAY
export const MAX_OPEN_PER_CONVERSATION = 10
export const MAX_OPEN_PER_PERSON = 30
/** Records are removed by a TTL index this long after the check was due. */
export const KEPT_AFTER_DUE_MS = 30 * DAY
export const DEFAULT_RUN_MS = 15_000
export const MAX_RUN_MS = 30_000
/** A run still marked running after this was cut short: its result is unknown and it is not repeated. */
export const RUN_LEASE_MS = 2 * MINUTE
export const RETRY_MS = MINUTE
export const MAX_EXCERPT = 600

const invalid = (message: string) => new AppError(400, 'invalid_request', message)

export type CheckPlan = { label: string; dueAt: Date }

export function planCheck(input: { label: unknown; dueAt: unknown }, now: Date): CheckPlan {
  const label =
    typeof input.label === 'string'
      ? stripInvisibleChars(input.label)
          .replace(/[\p{Cc}\s]+/gu, ' ')
          .trim()
      : ''

  if (!label || label.length > MAX_LABEL)
    throw invalid(`label must be 1-${String(MAX_LABEL)} characters`)
  const { dueAt } = input

  if (
    typeof dueAt !== 'string' ||
    !/(Z|[+-]\d{2}:\d{2})$/.test(dueAt) ||
    Number.isNaN(Date.parse(dueAt))
  )
    throw invalid('dueAt must be an ISO time with Z or an offset')
  const due = new Date(dueAt)

  assertLead(due, now)

  return { label, dueAt: due }
}

export function assertLead(dueAt: Date, now: Date): void {
  const lead = dueAt.getTime() - now.getTime()

  if (lead < MIN_LEAD_MS || lead > MAX_LEAD_MS)
    throw new AppError(
      400,
      'scheduled_check_time',
      'dueAt must be between 30 seconds and 90 days from now',
    )
}

export const runLimit = (timeoutMs: number | undefined) =>
  Math.min(timeoutMs ?? DEFAULT_RUN_MS, MAX_RUN_MS)
