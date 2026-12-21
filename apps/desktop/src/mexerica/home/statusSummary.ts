/** The team's status facts from the server. A missing fact is unavailable, never zero. */
export type TeamStatusFacts = {
  runningNow?: number
  questionsWaitingForYou?: number
  tasksDone?: number
  spentUsd?: number
}

export type TeamStatusSummary = {
  asOf: string
  windowStart: string
  windowDays: 7
  facts: TeamStatusFacts
}

function validInstant(value: unknown): value is string {
  return typeof value === 'string' && Number.isFinite(Date.parse(value))
}

function count(value: unknown): number | undefined {
  return Number.isSafeInteger(value) && (value as number) >= 0 ? (value as number) : undefined
}

function usd(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : undefined
}

/** Keeps only what the server sent well-formed; `null` when the window itself is unreadable. */
export function parseStatusSummary(value: unknown): TeamStatusSummary | null {
  const summary = value as Partial<Record<keyof TeamStatusSummary, unknown>> | null

  if (!summary || typeof summary !== 'object') return null
  if (!validInstant(summary.asOf) || !validInstant(summary.windowStart)) return null
  // The sentence says "Last 7 days": a different window would be labelled wrong.
  if (summary.windowDays !== 7) return null

  const raw = (summary.facts && typeof summary.facts === 'object' ? summary.facts : {}) as Record<
    string,
    unknown
  >
  const facts: TeamStatusFacts = {}
  const runningNow = count(raw.runningNow)
  const questionsWaitingForYou = count(raw.questionsWaitingForYou)
  const tasksDone = count(raw.tasksDone)
  const spentUsd = usd(raw.spentUsd)

  if (runningNow !== undefined) facts.runningNow = runningNow
  if (questionsWaitingForYou !== undefined) facts.questionsWaitingForYou = questionsWaitingForYou
  if (tasksDone !== undefined) facts.tasksDone = tasksDone
  if (spentUsd !== undefined) facts.spentUsd = spentUsd

  return { asOf: summary.asOf, windowStart: summary.windowStart, windowDays: 7, facts }
}
