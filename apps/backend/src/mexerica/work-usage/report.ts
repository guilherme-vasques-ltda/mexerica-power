import { zoneClock } from '@/lib/agent/agent-stats-time'

const DAY = 86_400_000

/** Find the first instant in the local month, even when local midnight is skipped. */
export function workUsageWindow(month: string, timeZone: string, asOf: Date) {
  const [year = 0, number = 0] = month.split('-').map(Number)
  const clock = zoneClock(timeZone)
  const boundary = (wall: number) => {
    let before = wall - DAY
    let after = wall + DAY

    while (after - before > 1) {
      const mid = Math.floor((before + after) / 2)

      if (clock(mid) < wall) before = mid
      else after = mid
    }

    return new Date(after)
  }

  return {
    from: boundary(Date.UTC(year, number - 1, 1)),
    to: boundary(Date.UTC(year, number, 1)),
    asOf,
  }
}

export type WorkUsageWindow = ReturnType<typeof workUsageWindow>

export type WorkUsageRow = {
  sessionId: string
  createdAt: Date
  parentSessionId?: string
  projectBotId?: string
  botTopicOf?: string
  taskReport?: { at: Date; status: string }
  approvalCards?: { askedAt: Date; resolvedAt?: Date; decision?: string }[]
}

/** Project provenance and private Agent topics are explicit. A current parent alone can change. */
export function reportAuthor(row: WorkUsageRow, botIds: ReadonlySet<string>): string | undefined {
  const candidates = new Set(
    [
      row.projectBotId,
      row.botTopicOf,
      botIds.has(row.sessionId) ? row.sessionId : undefined,
    ].filter((id): id is string => Boolean(id)),
  )
  const [only] = candidates

  return candidates.size === 1 && only && botIds.has(only) ? only : undefined
}

export function summarizeWorkUsage(
  rows: readonly WorkUsageRow[],
  { from, to, asOf }: WorkUsageWindow,
  botIds: ReadonlySet<string>,
  author?: string,
) {
  const counts = {
    reportedDoneInMonth: 0,
    fromBeforeMonth: 0,
    createdInMonth: 0,
    createdInMonthDoneNow: 0,
    direct: 0,
    delegated: 0,
    helpRecorded: 0,
    helpUnknown: 0,
    unknownAuthor: 0,
  }

  for (const row of rows) {
    const bot = reportAuthor(row, botIds)

    if (author && (author === 'unknown' ? bot !== undefined : author !== bot)) continue
    const report = row.taskReport

    if (!report || report.at < row.createdAt || report.at >= asOf) continue
    const createdInMonth = row.createdAt >= from && row.createdAt < to

    if (createdInMonth) counts.createdInMonth++
    if (report.status !== 'done') continue
    if (createdInMonth) counts.createdInMonthDoneNow++
    if (!(report.at >= from && report.at < to)) continue
    counts.reportedDoneInMonth++
    if (row.createdAt < from) counts.fromBeforeMonth++
    if (!bot) counts.unknownAuthor++
    if (row.parentSessionId) counts.delegated++
    else counts.direct++
    // Unlike a card marked finished, an explicit late choice establishes human input.
    if (
      row.approvalCards?.some(
        (card) =>
          card.resolvedAt &&
          card.askedAt >= row.createdAt &&
          card.resolvedAt >= card.askedAt &&
          card.resolvedAt <= report.at &&
          (card.decision === 'allow' || card.decision === 'reject'),
      )
    )
      counts.helpRecorded++
    else counts.helpUnknown++
  }

  return counts
}
