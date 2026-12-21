// The team status sentence on the Stats screen (MEP-1573): four facts counted on the server
// from what the viewer may read, over a rolling window. A fact that cannot be known right now
// (error, a cap hit, an unpriced model) is left out, never sent as zero.
import { agentConversations } from '@/lib/agent/db'
import { readableConversationScope } from '@/lib/agent/db/access'
import { OPEN_INPUT_REQUEST_FILTER, attentionInputRequests } from '@/lib/agent/db/pending-decision'
import { agentRuns } from '@/lib/agent/run-admission'
import { ACTIVE_RUNS_KEY, activeRunKey } from '@/lib/agent/run-store/shared'
import { queryTeamUsage } from '@/lib/agent/usage-query'
import { logError } from '@/lib/observability'
import { redisEnabled, withRedis } from '@/lib/redis'

export const STATUS_WINDOW_DAYS = 7
const DAY = 86_400_000
const MAX_INDEXED_RUNS = 2000
const MAX_OWN_CONVERSATIONS = 500
const CONFIRM_BATCH = 200

/** A read slower than this is left out, so one slow count never holds the others. */
export const READER_TIMEOUT_MS = 4000

export type StatusFacts = {
  runningNow?: number
  questionsWaitingForYou?: number
  tasksDone?: number
  spentUsd?: number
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

type LiveSession = { userId: string; sessionId: string }

async function indexedLiveSessions(): Promise<LiveSession[] | undefined> {
  if (!redisEnabled()) return []
  const members: string[] = []
  let cursor = '0'

  do {
    const page = await withRedis((redis) => redis.sscan(ACTIVE_RUNS_KEY, cursor, 'COUNT', 200))

    if (!page) return undefined
    cursor = page[0]
    members.push(...page[1])
    if (members.length > MAX_INDEXED_RUNS) return undefined
  } while (cursor !== '0')

  const sessions = members.flatMap((member) => {
    const [userId, ...rest] = member.split(':')
    const sessionId = rest.join(':')

    return userId && sessionId ? [{ userId, sessionId }] : []
  })
  const live: LiveSession[] = []

  // Presence only: a failed batch leaves the fact out instead of reading as no runs.
  for (let i = 0; i < sessions.length; i += CONFIRM_BATCH) {
    const batch = sessions.slice(i, i + CONFIRM_BATCH)
    const found = await withRedis((redis) =>
      batch
        .reduce(
          (read, { userId, sessionId }) => read.exists(activeRunKey(userId, sessionId)),
          redis.pipeline(),
        )
        .exec(),
    )

    if (!found || found.length !== batch.length || found.some(([error]) => error)) return undefined
    batch.forEach((session, at) => {
      if (found[at]?.[1] === 1) live.push(session)
    })
  }

  return live
}

const runningNow: StatusReader = async ({ teamId, viewerId }) => {
  const indexed = await indexedLiveSessions()

  if (!indexed) return
  const sessionIds = new Set(indexed.map((run) => run.sessionId))

  for (const run of agentRuns.values()) if (!run.done) sessionIds.add(run.sessionId)
  if (sessionIds.size === 0) return 0

  return agentConversations().countDocuments(
    {
      ...visibleTo(teamId, viewerId),
      sessionId: { $in: [...sessionIds] },
    },
    { maxTimeMS: READER_TIMEOUT_MS },
  )
}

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

const spentUsd: StatusReader = async ({ teamId, viewerId, windowStart, asOf }) => {
  const rows = await queryTeamUsage(teamId, {
    from: windowStart,
    to: asOf,
    groupBy: [],
    filters: {},
    viewerId,
  })

  if (rows.some((row) => row.costUsd === undefined)) return

  return rows.reduce((total, row) => total + (row.costUsd ?? 0), 0)
}

export const liveStatusReaders: StatusReaders = {
  runningNow,
  questionsWaitingForYou,
  tasksDone,
  spentUsd,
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
  const keys = Object.keys(readers) as (keyof StatusFacts)[]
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
