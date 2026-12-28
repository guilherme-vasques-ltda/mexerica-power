// What a Bot may bring up (MEP-1769): only something concrete in its own work, found without a
// model. "We have not talked in a while" is not one of them.
import { isDeepStrictEqual } from 'node:util'

import { attentionInputRequests } from '@/lib/agent/db/pending-decision'
import { NOT_A_BOT } from '@/lib/agent/db/read-state'
import { agentConversations, agentMessages } from '@/lib/agent/db/shared'
import { DAY } from '@/mexerica/berga/brief-policy'
import { clip } from '@/mexerica/berga/history-parts'
import { DEFAULT_DEADLINE_MS } from '@/mexerica/loops/policy'
import { loops } from '@/mexerica/loops/store'

import { LOOK_EVERY_MS } from './store'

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
type JobFact = Fact & { kind: 'waiting' | 'finished'; sessionId: string }
type DeadlineFact = Fact & { kind: 'deadline'; deadlineAt: Date }
export type Candidate = JobFact | DeadlineFact

/** A moment as the person's own clock shows it, so no message speaks in another zone. */
export const localStamp = (at: Date, timeZone: string) =>
  new Intl.DateTimeFormat('en-GB', { dateStyle: 'full', timeStyle: 'short', timeZone }).format(at)

function waitingFacts(row: AgentConversation, now: Date): JobFact[] {
  return attentionInputRequests(row)
    .filter(
      (request) =>
        now.getTime() - new Date(request.askedAt).getTime() >= WAITING_AFTER_MS &&
        (!request.snoozedUntil || request.snoozedUntil <= now),
    )
    .map((request) => ({
      key: `waiting:${row.sessionId}:${request.id}`,
      sessionId: row.sessionId,
      kind: 'waiting',
      title: clip(row.title || 'Untitled', TITLE),
      detail: clip(request.question, DETAIL),
      at: new Date(request.askedAt),
    }))
}

function finishedFact(row: AgentConversation, now: Date): JobFact[] {
  const report = row.taskReport
  const settled = row.memberSettledAt?.[row.userId]
  const snoozed = row.memberSnoozedUntil?.[row.userId]

  if (
    !report ||
    (report.status !== 'done' && report.status !== 'ready') ||
    now.getTime() - report.at.getTime() < FINISHED_AFTER_MS ||
    (settled && settled >= report.at) ||
    (snoozed && snoozed > now)
  )
    return []

  return [
    {
      key: `finished:${row.sessionId}:${report.id}`,
      sessionId: row.sessionId,
      kind: 'finished',
      title: clip(row.title || 'Untitled', TITLE),
      detail: clip(report.summary, DETAIL),
      at: report.at,
    },
  ]
}

/** Only a post from this job since this report covers it. Delivery to the parent Bot is internal. */
async function firstUnposted(row: Initiative, chatId: string, reports: JobFact[]) {
  if (!reports.length) return undefined
  const posted = await agentMessages().distinct('metadata.sourceSessionId', {
    sessionId: chatId,
    userId: row.userId,
    'metadata.sender.type': 'agent',
    'metadata.sender.id': row.botId,
    $or: reports.map(({ sessionId, at }) => ({
      'metadata.sourceSessionId': sessionId,
      createdAt: { $gte: at },
    })),
  })

  return reports.find((report) => !posted.includes(report.sessionId))
}

async function deadlineFacts(row: Initiative, now: Date): Promise<DeadlineFact[]> {
  const due = await loops()
    .find({
      sessionId: row.botId,
      userId: row.userId,
      teamId: row.teamId,
      status: 'active',
      deadlineAt: { $gt: now, $lte: new Date(now.getTime() + DEADLINE_WITHIN_MS) },
    })
    .sort({ deadlineAt: 1, _id: 1 })
    .limit(SCAN)
    .toArray()

  // Old records cannot distinguish an explicit week from the default. Stay quiet when ambiguous.
  return due
    .filter(
      (loop) =>
        loop.explicitDeadline ??
        loop.deadlineAt.getTime() - loop.createdAt.getTime() !== DEFAULT_DEADLINE_MS,
    )
    .map((loop) => ({
      key: `deadline:${loop._id.toHexString()}`,
      kind: 'deadline',
      title: clip(loop.reason, TITLE),
      detail: `Follow-up ends: ${localStamp(loop.deadlineAt, row.timeZone)}`,
      at: loop.createdAt,
      deadlineAt: loop.deadlineAt,
    }))
}

const oldest = (a: Fact, b: Fact) => a.at.getTime() - b.at.getTime()

/** Pick an unseen fact, or revalidate only the one countAsk already marked seen. */
export async function nextFact(
  row: Initiative,
  { bot, chat }: { bot: AgentConversation; chat: AgentConversation },
  now: Date,
  recheck?: Candidate,
): Promise<Candidate | undefined> {
  const seen = new Set(row.seen)
  const eligible = (fact: Fact) =>
    recheck ? isDeepStrictEqual(fact, recheck) : !seen.has(fact.key)
  const deadline =
    !recheck || recheck.kind === 'deadline'
      ? (await deadlineFacts(row, now)).find(eligible)
      : undefined

  if (recheck?.kind === 'deadline') return deadline
  if (deadline && deadline.deadlineAt.getTime() <= now.getTime() + LOOK_EVERY_MS) return deadline
  const jobs = await agentConversations()
    .find({
      ...NOT_A_BOT,
      teamId: row.teamId,
      userId: row.userId,
      parentSessionId: row.botId,
      ...(recheck ? { sessionId: recheck.sessionId } : {}),
      archivedAt: { $exists: false },
      lastActiveAt: { $gte: new Date(now.getTime() - MAX_AGE_MS) },
    })
    .sort({ lastActiveAt: -1 })
    .limit(SCAN)
    .toArray()
  const waiting = [bot, ...jobs]
    .flatMap((task) => waitingFacts(task, now))
    .filter(eligible)
    .sort(oldest)[0]

  if (waiting || deadline) return waiting ?? deadline
  const reports = jobs
    .flatMap((task) => finishedFact(task, now))
    .filter(eligible)
    .sort(oldest)

  return await firstUnposted(row, chat.sessionId, reports)
}
