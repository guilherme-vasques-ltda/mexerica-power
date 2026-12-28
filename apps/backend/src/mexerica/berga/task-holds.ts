// A limit on a Bot in general does not prove that it stopped this particular job.
// Only the live head of that job's queue can explain the wait. Never store a second notice.
import { attentionInputRequests } from '@/lib/agent/db/pending-decision'
import { agentConversations } from '@/lib/agent/db/shared'
import { usageHeld } from '@/lib/agent/pending-message-types'
import { localQueues, parsePending, pendingKey, tryRedis } from '@/lib/agent/pending-messages'
import { getLocalActiveAgentRun } from '@/lib/agent/run-admission'
import { getActiveAgentRunsForSessions } from '@/lib/agent/run-store'

import type { BergaRequestView, BergaScope } from './dispatch-store'
import type { PendingUserMessage } from '@/lib/agent/pending-message-types'

type Job = { sessionId: string; botId: string }

export function blockingHead(head: PendingUserMessage | undefined, userId: string) {
  if (!head || (head.actorUserId && head.actorUserId !== userId)) return false
  const hold = head.usageHold

  return (
    Boolean(hold) &&
    typeof hold === 'object' &&
    !Array.isArray(hold) &&
    (hold.until === undefined ||
      (typeof hold.until === 'string' && Number.isFinite(Date.parse(hold.until)))) &&
    Boolean(usageHeld(head))
  )
}

async function heldJobs(scope: BergaScope, jobs: Job[]) {
  const { userId, teamId } = scope
  const keys = jobs.map(({ sessionId }) => pendingKey(userId, sessionId))
  const heads = await tryRedis((client) =>
    keys.reduce((pipeline, key) => pipeline.lindex(key, 0), client.pipeline()).exec(),
  )
  const candidates = jobs.filter(({ sessionId }, index) => {
    const head =
      localQueues.get(pendingKey(userId, sessionId))?.[0] ?? parsePending(heads?.[index]?.[1])

    return blockingHead(head ?? undefined, userId) && !getLocalActiveAgentRun(userId, sessionId)
  })

  if (!candidates.length) return new Set<string>()

  const rows = await agentConversations()
    .find(
      {
        teamId,
        userId,
        sessionId: { $in: candidates.map((job) => job.sessionId) },
        archivedAt: { $exists: false },
      },
      { projection: { userId: 1, sessionId: 1, parentSessionId: 1, inputRequests: 1 } },
    )
    .toArray()
  const runs = await getActiveAgentRunsForSessions(rows)
  const parents = new Map(candidates.map((job) => [job.sessionId, job.botId]))

  return new Set(
    rows.flatMap((row, index) =>
      !runs[index] &&
      parents.get(row.sessionId) === row.parentSessionId &&
      !attentionInputRequests(row).length
        ? [row.sessionId]
        : [],
    ),
  )
}

/** Supplement the person's live Tower response only. A missed read leaves the normal status. */
export async function withTaskHolds<T extends BergaRequestView>(
  scope: BergaScope,
  requests: T[],
  read = heldJobs,
): Promise<T[]> {
  const jobs = requests.flatMap((request) =>
    request.status === 'running'
      ? request.steps.flatMap(({ status, sessionId, botId, outcome }) =>
          status === 'running' && sessionId && !outcome ? [{ sessionId, botId }] : [],
        )
      : [],
  )

  if (!jobs.length) return requests
  const held = await read(scope, jobs).catch(() => new Set<string>())

  if (!held.size) return requests

  return requests.map((request) =>
    request.status !== 'running'
      ? request
      : {
          ...request,
          steps: request.steps.map((step) =>
            step.status === 'running' && !step.outcome && step.sessionId && held.has(step.sessionId)
              ? { ...step, usageHeld: true as const }
              : step,
          ),
        },
  )
}
