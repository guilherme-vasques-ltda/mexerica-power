// One-time checks (MEP-1554): what the server says about each check, read defensively. An older
// server, the feature switched off or a shape this app does not know hides them.

export const CHECK_STATUSES = [
  'proposed',
  'scheduled',
  'running',
  'done',
  'refused',
  'uncertain',
  'expired',
  'cancelled',
] as const
export type CheckStatus = (typeof CHECK_STATUSES)[number]
export type CheckOutcome = 'match' | 'no_match' | 'error'

export type CheckHttp = {
  url: string
  method: string
  expectStatus: number
  expectBodyContains: string | null
}

export type CheckRow = {
  id: string
  sessionId: string
  createdBy: 'owner' | 'bot'
  label: string
  http: CheckHttp | null
  dueAt: string
  status: CheckStatus
  outcome: CheckOutcome | null
}

export const announcesChecks = (value: unknown) =>
  (value as { scheduledChecks?: unknown } | null | undefined)?.scheduledChecks === 1

const text = (value: unknown): value is string => typeof value === 'string'

function parseHttp(value: unknown): CheckHttp | null {
  const http = value as Partial<CheckHttp> | null

  if (!http || !text(http.url) || !text(http.method) || typeof http.expectStatus !== 'number')
    return null

  return {
    url: http.url,
    method: http.method,
    expectStatus: http.expectStatus,
    expectBodyContains: text(http.expectBodyContains) ? http.expectBodyContains : null,
  }
}

export function parseCheck(value: unknown): CheckRow | null {
  const row = value as Record<string, unknown> | null

  if (
    !row ||
    typeof row !== 'object' ||
    !text(row.id) ||
    !text(row.sessionId) ||
    !text(row.label) ||
    !text(row.dueAt) ||
    Number.isNaN(Date.parse(row.dueAt)) ||
    !CHECK_STATUSES.includes(row.status as CheckStatus)
  )
    return null
  const http = parseHttp(row.http)

  // A proposal is accepted for the address it shows: one that shows none is not offered.
  if (row.status === 'proposed' && !http) return null

  return {
    id: row.id,
    sessionId: row.sessionId,
    createdBy: row.createdBy === 'bot' ? 'bot' : 'owner',
    label: row.label,
    http,
    dueAt: row.dueAt,
    status: row.status as CheckStatus,
    outcome:
      row.outcome === 'match' || row.outcome === 'no_match' || row.outcome === 'error'
        ? row.outcome
        : null,
  }
}

/** The list, keeping the rows it understands; null when the answer is not a list of checks. */
export function parseChecks(value: unknown): CheckRow[] | null {
  const checks = (value as { checks?: unknown } | null)?.checks

  return Array.isArray(checks) ? checks.flatMap((row) => parseCheck(row) ?? []) : null
}

export const canCancel = (row: Pick<CheckRow, 'status'>) =>
  row.status === 'proposed' || row.status === 'scheduled'

/** Proposals first, then what is still to come (soonest first), then what ended (latest first). */
export function orderChecks(rows: readonly CheckRow[]): CheckRow[] {
  const rank = (row: CheckRow) =>
    row.status === 'proposed' ? 0 : row.status === 'scheduled' || row.status === 'running' ? 1 : 2

  return [...rows].sort((a, b) => {
    const byRank = rank(a) - rank(b)
    const byTime = Date.parse(a.dueAt) - Date.parse(b.dueAt)

    return byRank || (rank(a) === 2 ? -byTime : byTime)
  })
}

export type CheckDraft = {
  sessionId: string
  label: string
  url: string
  /** `YYYY-MM-DDTHH:mm` on this computer's clock. */
  at: string
  contains: string
  consent: boolean
}

export type NewCheck = {
  sessionId: string
  label: string
  dueAt: string
  check: { kind: 'http'; url: string; expectBodyContains?: string }
  ownerConsent: true
}

export type DraftProblem = 'missing' | 'url' | 'time' | 'consent'

const MIN_LEAD_MS = 45_000
/** What a suggested time leaves for filling in the form. */
const FILL_MS = 5 * 60_000

/** The next full hour on this computer's clock that leaves time to fill in the form, as it keeps it. */
export function suggestedTime(now: Date): string {
  const at = new Date(now.getTime() + 3_600_000 + FILL_MS)
  const two = (value: number) => String(value).padStart(2, '0')

  return `${String(at.getFullYear())}-${two(at.getMonth() + 1)}-${two(at.getDate())}T${two(at.getHours())}:00`
}

/** The request a filled form makes, or what is still wrong with it. */
export function checkInput(
  draft: CheckDraft,
  now: Date,
): { value: NewCheck } | { problem: DraftProblem } {
  const label = draft.label.trim()
  const contains = draft.contains.trim()

  if (!label || !draft.sessionId) return { problem: 'missing' }
  let url: URL

  try {
    url = new URL(draft.url.trim())
  } catch {
    return { problem: 'url' }
  }
  if (url.protocol !== 'https:' || url.username || url.password) return { problem: 'url' }
  const due = new Date(draft.at)

  if (Number.isNaN(due.getTime()) || due.getTime() < now.getTime() + MIN_LEAD_MS)
    return { problem: 'time' }
  if (!draft.consent) return { problem: 'consent' }

  return {
    value: {
      sessionId: draft.sessionId,
      label,
      dueAt: due.toISOString(),
      check: { kind: 'http', url: url.href, ...(contains ? { expectBodyContains: contains } : {}) },
      ownerConsent: true,
    },
  }
}
