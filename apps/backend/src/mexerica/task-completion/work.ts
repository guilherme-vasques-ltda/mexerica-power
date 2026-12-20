import { ObjectId } from 'mongodb'

import { agentConversations, liveAttachment } from '@/lib/agent/db/shared'
import { localQueues, pendingKey } from '@/lib/agent/pending-messages'
import { reminders } from '@/lib/agent/reminders'
import { localSessionHasWork } from '@/lib/agent/run-admission'
import { activeRunKey, activeRunReservationKey } from '@/lib/agent/run-store/shared'
import { agentTriggers } from '@/lib/agent/trigger-db'
import { readRuntimeStates } from '@/lib/claude-code-preview/runtime-state-store'
import { probeExecutionState } from '@/lib/claude-code-preview/session-execution-state'
import { redisEnabled, withRedis } from '@/lib/redis'
import { loops } from '@/mexerica/loops/store'
import { OPEN_RUN_STATUSES } from '@/mexerica/workflows/policy'
import { workflowRuns } from '@/mexerica/workflows/store'
import { userTeamSidebarFavorites } from '@/models/team'

import { noLocalWork, runtimeWork } from './policy'

import type { AgentConversation } from '@/lib/agent/db/shared'

type Work = 'clear' | 'blocked' | 'unknown'

async function runAndQueue(row: AgentConversation): Promise<Work> {
  const { userId, sessionId } = row
  const queue = pendingKey(userId, sessionId)

  if (localSessionHasWork(userId, sessionId) || localQueues.get(queue)?.length) return 'blocked'
  if (!redisEnabled()) return 'clear'
  const exists = await withRedis((redis) =>
    redis.exists(
      queue,
      activeRunKey(userId, sessionId),
      activeRunReservationKey(userId, sessionId),
    ),
  )

  return exists === null ? 'unknown' : exists ? 'blocked' : 'clear'
}

export async function workState(row: AgentConversation): Promise<Work> {
  if (!row._id) return 'unknown'
  const { sessionId, teamId } = row
  const scope = { teamId, sessionId }
  const attachment = liveAttachment(row)
  const [local, relatedQuestion, child, loop, trigger, reminder, workflow, runtime, admission] =
    await Promise.all([
      agentConversations().findOne({ _id: row._id, ...noLocalWork }, { projection: { _id: 1 } }),
      agentConversations().findOne(
        {
          teamId,
          'inputRequests.about': {
            $in: [sessionId, ...(row.linkedResources ?? []).map(({ id }) => id)],
          },
        },
        { projection: { _id: 1 } },
      ),
      agentConversations().findOne(
        {
          teamId,
          parentSessionId: sessionId,
          archivedAt: { $exists: false },
          'taskReport.status': { $ne: 'done' },
        },
        { projection: { _id: 1 } },
      ),
      loops().findOne({ ...scope, status: 'active' }, { projection: { _id: 1 } }),
      agentTriggers().findOne({ targetSessionId: sessionId }, { projection: { _id: 1 } }),
      reminders().findOne(
        { ...scope, status: { $nin: ['cancelled', 'delivered'] } },
        { projection: { _id: 1 } },
      ),
      workflowRuns().findOne(
        {
          teamId,
          'definitionSnapshot.sessionId': sessionId,
          status: { $in: [...OPEN_RUN_STATUSES, 'failed'] },
        },
        { projection: { _id: 1 } },
      ),
      attachment && teamId
        ? readRuntimeStates(teamId, [attachment.openabSessionId]).then(([state]) =>
            runtimeWork(state ?? null),
          )
        : row.claudeCodePreview
          ? 'unknown'
          : 'clear',
      runAndQueue(row),
    ])

  if (
    !local ||
    relatedQuestion ||
    child ||
    loop ||
    trigger ||
    reminder ||
    workflow ||
    runtime === 'blocked' ||
    admission === 'blocked'
  )
    return 'blocked'
  if (runtime === 'unknown' && attachment && admission === 'clear')
    return probeExecutionState(row, 1500).then(runtimeWork, () => 'unknown')

  return runtime === 'unknown' || admission === 'unknown' ? 'unknown' : 'clear'
}

export function archivedOrSnoozed(row: AgentConversation, userId: string, now: Date) {
  const snooze = row.memberSnoozedUntil?.[userId]

  return Boolean(row.memberArchivedAt?.[userId] || (snooze && snooze > now))
}

export async function pinnedMembers(row: AgentConversation, members: string[]) {
  if (!row.teamId || !ObjectId.isValid(row.teamId)) return new Set<string>()
  const href = `/teams/${row.teamId}/agent/${encodeURIComponent(row.sessionId)}`
  const users = await userTeamSidebarFavorites().distinct('userId', {
    teamId: new ObjectId(row.teamId),
    userId: { $in: members },
    $or: [{ 'entries.href': href }, { 'entries.key': `agent-session:${row.sessionId}` }],
  })

  return new Set(users)
}
