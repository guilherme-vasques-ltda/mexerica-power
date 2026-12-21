// The team status sentence on the Stats screen (MEP-1573): facts counted on the server from
// what the viewer may read, over a rolling window. A fact that cannot be known right now (an
// error, a cap hit, a slow read) is left out, never sent as zero. Only facts whose query filters
// by the viewer's access before any cap are here: spend (team-wide usage totals) and conversations
// in progress (a global run index with no access-filtered bounded read) are not.
import { agentConversations } from '@/lib/agent/db'
import { readableConversationScope } from '@/lib/agent/db/access'
import { OPEN_INPUT_REQUEST_FILTER, attentionInputRequests } from '@/lib/agent/db/pending-decision'
import { logError } from '@/lib/observability'

export const STATUS_WINDOW_DAYS = 7
const DAY = 86_400_000
const MAX_OWN_CONVERSATIONS = 500

/** A read slower than this is left out, so one slow count never holds the others. */
export const READER_TIMEOUT_MS = 4000

export type StatusFacts = {
  questionsWaitingForYou?: number
  tasksDone?: number
}

export type StatusSummary = {
  asOf: string
  windowStart: string
  windowDays: number
  facts: StatusFacts
}

export type StatusScope = { teamId: string; viewerId: string; windowStart: Date; asOf: Date }
/** A count, or undefined when it cannot be known; a throw counts as unknown too. */
export type StatusReader = (scope: StatusScope) => Promise<number | undefined>
export type StatusReaders = Record<keyof StatusFacts, StatusReader>

const notArchived = (viewerId: string) => ({
  archivedAt: { $exists: false },
  [`memberArchivedAt.${viewerId}`]: { $exists: false },
})

// The same scope as the conversation list: this team, no Slack records, only what the viewer reads.
const visibleTo = (teamId: string, viewerId: string) =>
  readableConversationScope(notArchived(viewerId), viewerId, teamId)

// Only open questions in the viewer's own conversations: no sign-in asks, tool approvals or
// Berga attention, which is why the label says "questions".
const questionsWaitingForYou: StatusReader = async ({ teamId, viewerId, asOf }) => {
  const rows = await agentConversations()
    .find(
      {
        userId: viewerId,
        teamId,
        external: { $exists: false },
        ...notArchived(viewerId),
        ...OPEN_INPUT_REQUEST_FILTER,
      },
      {
        maxTimeMS: READER_TIMEOUT_MS,
        projection: {
          botOnboarding: 1,
          'inputRequests.id': 1,
          'inputRequests.status': 1,
          'inputRequests.category': 1,
          'inputRequests.askedAt': 1,
          'inputRequests.snoozedUntil': 1,
        },
      },
    )
    .limit(MAX_OWN_CONVERSATIONS + 1)
    .toArray()

  if (rows.length > MAX_OWN_CONVERSATIONS) return

  return rows.reduce(
    (total, row) =>
      total +
      attentionInputRequests(row).filter(
        (request) => !request.snoozedUntil || new Date(request.snoozedUntil) <= asOf,
      ).length,
    0,
  )
}

// One definition of "done": the task report. taskCompletion.mergedAt is never added, so a task
// that is both reported done and merged counts once.
const tasksDone: StatusReader = ({ teamId, viewerId, windowStart, asOf }) =>
  agentConversations().countDocuments(
    {
      ...visibleTo(teamId, viewerId),
      'taskReport.status': 'done',
      'taskReport.at': { $gte: windowStart, $lt: asOf },
    },
    { maxTimeMS: READER_TIMEOUT_MS },
  )

export const liveStatusReaders: StatusReaders = {
  questionsWaitingForYou,
  tasksDone,
}

function withinTime(
  read: Promise<number | undefined>,
  timeoutMs: number,
): Promise<number | undefined> {
  let timer: ReturnType<typeof setTimeout> | undefined
  const late = new Promise<undefined>((resolve) => {
    timer = setTimeout(() => {
      resolve(undefined)
    }, timeoutMs)
  })

  return Promise.race([read, late]).finally(() => {
    clearTimeout(timer)
  })
}

export async function buildStatusSummary(
  who: { teamId: string; viewerId: string },
  deps: { now?: () => Date; readers?: Partial<StatusReaders>; timeoutMs?: number } = {},
): Promise<StatusSummary> {
  const asOf = (deps.now ?? (() => new Date()))()
  const windowStart = new Date(asOf.getTime() - STATUS_WINDOW_DAYS * DAY)
  const scope: StatusScope = { ...who, asOf, windowStart }
  const readers = { ...liveStatusReaders, ...deps.readers }
  const keys = Object.keys(liveStatusReaders) as (keyof StatusFacts)[]
  const results = await Promise.allSettled(
    keys.map((key) => withinTime(readers[key](scope), deps.timeoutMs ?? READER_TIMEOUT_MS)),
  )
  const facts: StatusFacts = {}

  results.forEach((result, i) => {
    const key = keys[i]

    if (result.status === 'rejected')
      logError('mexerica.status_summary.reader_failed', result.reason, { fact: key })
    else if (key && result.value !== undefined && Number.isFinite(result.value))
      facts[key] = result.value
  })

  return {
    asOf: asOf.toISOString(),
    windowStart: windowStart.toISOString(),
    windowDays: STATUS_WINDOW_DAYS,
    facts,
  }
}
