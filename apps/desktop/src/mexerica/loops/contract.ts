// Loops (MEP-994): what the server says about the checks Bots scheduled on themselves, read
// defensively. An older server, Loops switched off or a shape this app does not know hides them.

export const LOOP_STATUSES = ['active', 'paused', 'resolved', 'exhausted', 'cancelled'] as const
export type LoopStatus = (typeof LOOP_STATUSES)[number]

export type LoopRow = {
  id: string
  sessionId: string
  reason: string
  check: string
  status: LoopStatus
  checks: number
  maxChecks: number
  nextCheckAt: string | null
  deadlineAt: string
  createdAt: string
  endedAt: string | null
  outcome: string | null
  tokensWeek: number
  tokensTotal: number
  forgotten: boolean
}

export type LoopsSnapshot = { loops: LoopRow[]; tokensWeek: number }

/** Whether the server announces Loops (`loops: 1` in the home's capabilities). */
export const announcesLoops = (value: unknown) =>
  (value as { loops?: unknown } | null | undefined)?.loops === 1

const count = (value: unknown) =>
  typeof value === 'number' && Number.isSafeInteger(value) && value >= 0
const text = (value: unknown) => typeof value === 'string'
const time = (value: unknown) => typeof value === 'string' && !Number.isNaN(Date.parse(value))
const optional = (value: unknown, check: (v: unknown) => boolean) => value === null || check(value)

export function parseLoop(value: unknown): LoopRow | null {
  const row = value as Record<string, unknown> | null

  if (
    !row ||
    typeof row !== 'object' ||
    !text(row.id) ||
    !text(row.sessionId) ||
    !text(row.reason) ||
    !text(row.check) ||
    !LOOP_STATUSES.includes(row.status as LoopStatus) ||
    !count(row.checks) ||
    !count(row.maxChecks) ||
    !optional(row.nextCheckAt, time) ||
    !time(row.deadlineAt) ||
    !time(row.createdAt) ||
    !optional(row.endedAt, time) ||
    !optional(row.outcome, text) ||
    !count(row.tokensWeek) ||
    !count(row.tokensTotal) ||
    typeof row.forgotten !== 'boolean'
  )
    return null

  return {
    id: row.id as string,
    sessionId: row.sessionId as string,
    reason: row.reason as string,
    check: row.check as string,
    status: row.status as LoopStatus,
    checks: row.checks as number,
    maxChecks: row.maxChecks as number,
    nextCheckAt: row.nextCheckAt as string | null,
    deadlineAt: row.deadlineAt as string,
    createdAt: row.createdAt as string,
    endedAt: row.endedAt as string | null,
    outcome: row.outcome as string | null,
    tokensWeek: row.tokensWeek as number,
    tokensTotal: row.tokensTotal as number,
    forgotten: row.forgotten,
  }
}

/** The list, keeping the rows it understands; null when the answer is not a list of loops. */
export function parseLoops(value: unknown): LoopsSnapshot | null {
  const body = value as { loops?: unknown; tokensWeek?: unknown } | null

  if (!body || !Array.isArray(body.loops) || !count(body.tokensWeek)) return null

  return {
    loops: body.loops.flatMap((row) => parseLoop(row) ?? []),
    tokensWeek: body.tokensWeek as number,
  }
}

export const isOpen = (row: Pick<LoopRow, 'status'>) =>
  row.status === 'active' || row.status === 'paused'

/** The Bots whose loops cost the most this week, most first; Bots that spent nothing are left out. */
export function topSpenders(rows: readonly LoopRow[], limit = 3) {
  const byBot = new Map<string, { sessionId: string; tokensWeek: number; loops: number }>()

  for (const row of rows) {
    const entry = byBot.get(row.sessionId) ?? { sessionId: row.sessionId, tokensWeek: 0, loops: 0 }

    entry.tokensWeek += row.tokensWeek
    entry.loops += 1
    byBot.set(row.sessionId, entry)
  }

  return [...byBot.values()]
    .filter((entry) => entry.tokensWeek > 0)
    .sort((a, b) => b.tokensWeek - a.tokensWeek || a.sessionId.localeCompare(b.sessionId))
    .slice(0, limit)
}

/** Open loops first (forgotten ones on top, then the soonest check), then the ended ones. */
export function orderLoops(rows: readonly LoopRow[]): LoopRow[] {
  const rank = (row: LoopRow) => (isOpen(row) ? (row.forgotten ? 0 : 1) : 2)
  const next = (row: LoopRow) => (row.nextCheckAt ? Date.parse(row.nextCheckAt) : Infinity)

  return [...rows].sort(
    (a, b) =>
      rank(a) - rank(b) ||
      next(a) - next(b) ||
      Date.parse(b.endedAt ?? b.createdAt) - Date.parse(a.endedAt ?? a.createdAt),
  )
}

/** Tokens as people read them: 950, 12k, 1.4M. */
export function formatTokens(tokens: number, locale: string): string {
  return new Intl.NumberFormat(locale, { notation: 'compact', maximumFractionDigits: 1 }).format(
    tokens,
  )
}
