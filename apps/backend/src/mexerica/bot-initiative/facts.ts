// What a Bot may bring up (MEP-1769): only something concrete in its own work, found without a
// model. "We have not talked in a while" is not one of them.
import { attentionInputRequests } from '@/lib/agent/db/pending-decision'
import { NOT_A_BOT } from '@/lib/agent/db/read-state'
import { agentConversations } from '@/lib/agent/db/shared'
import { DAY } from '@/mexerica/berga/brief-policy'
import { clip } from '@/mexerica/berga/history-parts'
import { loops } from '@/mexerica/loops/store'

import type { FactKind, Initiative } from './store'
import type { AgentConversation } from '@/lib/agent/db/shared'

const HOUR = 3_600_000

/** A question is given this long to be answered before the Bot brings it up. */
export const WAITING_AFTER_MS = 2 * HOUR
export const FINISHED_AFTER_MS = HOUR
export const DEADLINE_WITHIN_MS = DAY
const MAX_AGE_MS = 7 * DAY
const SCAN = 50
const TITLE = 120
const DETAIL = 400

export type Fact = { key: string; kind: FactKind; title: string; detail: string; at: Date }

/** A moment as the person's own clock shows it, so no message speaks in another zone. */
export const localStamp = (at: Date, timeZone: string) =>
  new Intl.DateTimeFormat('en-GB', { dateStyle: 'full', timeStyle: 'short', timeZone }).format(at)

function waitingFacts(row: AgentConversation, now: Date): Fact[] {
  return attentionInputRequests(row)
    .filter(
      (request) =>
        now.getTime() - new Date(request.askedAt).getTime() >= WAITING_AFTER_MS &&
        (!request.snoozedUntil || request.snoozedUntil <= now),
    )
    .map((request) => ({
      key: `waiting:${row.sessionId}:${request.id}`,
      kind: 'waiting',
      title: clip(row.title || 'Untitled', TITLE),
      detail: clip(request.question, DETAIL),
      at: new Date(request.askedAt),
    }))
}

/** Finished, and nobody went back to it: neither the person nor the Bot in their chat. */
function finishedFact(row: AgentConversation, chatAt: Date, now: Date): Fact[] {
  const report = row.taskReport

  if (
    !report ||
    (report.status !== 'done' && report.status !== 'ready') ||
    now.getTime() - report.at.getTime() < FINISHED_AFTER_MS ||
    chatAt > report.at
  )
    return []

  return [
    {
      key: `finished:${row.sessionId}:${report.id}`,
      kind: 'finished',
      title: clip(row.title || 'Untitled', TITLE),
      detail: clip(report.summary, DETAIL),
      at: report.at,
    },
  ]
}

async function deadlineFacts(row: Initiative, now: Date): Promise<Fact[]> {
  const due = await loops()
    .find({
      sessionId: row.botId,
      userId: row.userId,
      teamId: row.teamId,
      status: 'active',
      deadlineAt: { $gt: now, $lte: new Date(now.getTime() + DEADLINE_WITHIN_MS) },
    })
    .limit(SCAN)
    .toArray()

  return due.map((loop) => ({
    key: `deadline:${loop._id.toHexString()}`,
    kind: 'deadline',
    title: clip(loop.reason, TITLE),
    detail: `Agreed deadline: ${localStamp(loop.deadlineAt, row.timeZone)}`,
    at: loop.createdAt,
  }))
}

const RANK: Record<FactKind, number> = { waiting: 0, deadline: 1, finished: 2 }

/** The most pressing thing this Bot has not thought about yet, or none. */
export async function nextFact(
  row: Initiative,
  bot: AgentConversation,
  chatAt: Date,
  now: Date,
): Promise<Fact | undefined> {
  const jobs = await agentConversations()
    .find({
      ...NOT_A_BOT,
      teamId: row.teamId,
      userId: row.userId,
      parentSessionId: row.botId,
      archivedAt: { $exists: false },
      lastActiveAt: { $gte: new Date(now.getTime() - MAX_AGE_MS) },
    })
    .sort({ lastActiveAt: -1 })
    .limit(SCAN)
    .toArray()
  const seen = new Set(row.seen)

  return [
    ...[bot, ...jobs].flatMap((task) => waitingFacts(task, now)),
    ...jobs.flatMap((task) => finishedFact(task, chatAt, now)),
    ...(await deadlineFacts(row, now)),
  ]
    .filter((fact) => !seen.has(fact.key))
    .sort((a, b) => RANK[a.kind] - RANK[b.kind] || a.at.getTime() - b.at.getTime())[0]
}
