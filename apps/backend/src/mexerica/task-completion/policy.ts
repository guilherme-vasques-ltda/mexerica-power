import { NOT_BERGA, isBerga } from '@/mexerica/berga/marker'
import { NOT_SKYBERGA_CHAT, isSkybergaChat } from '@/mexerica/skyberga/chat-marker'

import type { AgentConversation } from '@/lib/agent/db/shared'
import type { SessionResource } from '@/lib/agent/session-resources'
import type { SessionExecutionState } from '@/lib/claude-code-preview/runtime-execution-snapshot'
import type { Filter } from 'mongodb'

export type CompletionActivity = {
  lastActiveAt: Date
  activitySeq?: number
  transcriptWrittenAt?: Date
  messageCount: number
}

export type TaskCompletionMark = {
  mergedAt: Date
  resourceId: string
  activity: CompletionActivity
  members: string[]
}

export type TaskCompletionFields = {
  taskCompletion?: TaskCompletionMark
  taskCompletionNever?: string[]
  taskCompletionAttention?: { at: Date; blocked: boolean }
  taskCompletionPendingMerges?: string[]
  taskCompletionUncertainMerges?: true
}

export const taskShape: Filter<AgentConversation> = {
  ...NOT_BERGA,
  ...NOT_SKYBERGA_CHAT,
  kind: { $exists: false },
  avatar: { $exists: false },
  parentSessionId: { $exists: false },
  external: { $exists: false },
  'metadata.trigger': { $exists: false },
  webhookDispatched: { $ne: true },
}

export function isCompletionTask(row: AgentConversation) {
  return (
    row.kind === undefined &&
    row.avatar === undefined &&
    row.parentSessionId === undefined &&
    row.external === undefined &&
    !isBerga(row) &&
    !isSkybergaChat(row) &&
    !('trigger' in (row.metadata ?? {})) &&
    !row.webhookDispatched
  )
}

export function primaryMergedPull(links: SessionResource[] = []) {
  const pulls = links.filter((link) => link.kind !== 'issue' && link.provider !== 'linear')
  const [pull] = pulls

  if (
    pulls.length !== 1 ||
    !pull ||
    pull.provider !== 'github' ||
    pull.state !== 'merged' ||
    pull.draft ||
    pull.health ||
    (pull.watch?.enabled && pull.watch.status !== 'green')
  )
    return null
  const mergedAt = new Date(pull.mergedAt ?? '')

  return Number.isFinite(+mergedAt) ? { pull, mergedAt } : null
}

export function activityOf(row: AgentConversation): CompletionActivity {
  return {
    lastActiveAt: row.lastActiveAt,
    ...(row.activitySeq !== undefined && { activitySeq: row.activitySeq }),
    ...(row.transcriptWrittenAt !== undefined && { transcriptWrittenAt: row.transcriptWrittenAt }),
    messageCount: row.messageCount,
  }
}

export function sameActivity(row: AgentConversation, activity: CompletionActivity) {
  return (
    +row.lastActiveAt === +activity.lastActiveAt &&
    row.activitySeq === activity.activitySeq &&
    (row.transcriptWrittenAt?.getTime() ?? null) ===
      (activity.transcriptWrittenAt?.getTime() ?? null) &&
    row.messageCount === activity.messageCount
  )
}

export function activityFilter(activity: CompletionActivity): Filter<AgentConversation> {
  return {
    lastActiveAt: activity.lastActiveAt,
    messageCount: activity.messageCount,
    activitySeq: activity.activitySeq ?? { $exists: false },
    transcriptWrittenAt: activity.transcriptWrittenAt ?? { $exists: false },
  }
}

export const noLocalWork: Filter<AgentConversation> = {
  'inputRequests.0': { $exists: false },
  pendingDecision: { $exists: false },
  'waitingAnswers.0': { $exists: false },
  approvalCards: {
    $not: {
      $elemMatch: {
        $or: [
          { status: 'waiting' },
          { status: 'timed_out', cut: true },
          { delivery: { $in: ['pending', 'failed'] } },
        ],
      },
    },
  },
  'pendingUnsignedSteers.0': { $exists: false },
  'taskCompletionAttention.blocked': { $ne: true },
  'taskCompletionPendingMerges.0': { $exists: false },
  taskCompletionUncertainMerges: { $ne: true },
  'claudeCodePreviewContext.activeTurnKey': { $exists: false },
  'claudeCodePreviewContext.handedOffTurnKey': { $exists: false },
  runtimeOperation: { $exists: false },
  claudeCodePreviewWorkLost: { $exists: false },
  signInRequest: { $exists: false },
  'taskReport.status': { $nin: ['waiting', 'blocked', 'failed'] },
  'mexericaTaskPlan.status': { $nin: ['proposed', 'active', 'paused'] },
  'delegation.ready': { $ne: false },
}

export function runtimeWork(
  snapshot: SessionExecutionState | null,
): 'clear' | 'blocked' | 'unknown' {
  if (!snapshot || ['disconnected', 'unsupported', 'unknown'].includes(snapshot.state))
    return 'unknown'
  if (
    !['idle', 'dormant'].includes(snapshot.state) ||
    (snapshot.phase && !['idle', 'dormant'].includes(snapshot.phase)) ||
    (snapshot.operation && snapshot.operation !== 'none') ||
    snapshot.requestPending ||
    snapshot.requests?.length ||
    snapshot.automation?.running ||
    snapshot.automation?.pending.length ||
    snapshot.automation?.error ||
    Object.values(snapshot.asyncTasks ?? {}).some(
      ({ state }) => !['completed', 'done', 'cancelled'].includes(state),
    ) ||
    snapshot.tools?.some(
      ({ terminal, status }) =>
        terminal?.status === 'running' ||
        Boolean(terminal?.exit?.signal) ||
        (typeof terminal?.exit?.exitCode === 'number' && terminal.exit.exitCode !== 0) ||
        (status && !['completed', 'cancelled'].includes(status)),
    )
  )
    return 'blocked'
  if (snapshot.lastOutcome !== undefined && snapshot.lastOutcome !== null) {
    const { stopReason, result, error } = snapshot.lastOutcome as {
      stopReason?: string
      result?: { stopReason?: string }
      error?: unknown
    }

    if (error || (result?.stopReason ?? stopReason) !== 'end_turn') return 'blocked'
  }

  return 'clear'
}
