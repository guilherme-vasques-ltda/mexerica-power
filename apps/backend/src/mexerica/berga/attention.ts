import { config } from '@/config'
import { NOT_A_BOT } from '@/lib/agent/db/read-state'
import { agentConversations } from '@/lib/agent/db/shared'
import { agentTriggers } from '@/lib/agent/trigger-db'

import { pageOutcomeReminders } from '../pages/outcomes/reminders'
import { waitingRoutineReconnects } from '../routine-reconnect/decide'

import { autopilotSettings, normalizeAutopilotScope } from './autopilot-settings'
import { bergaRequests, clip } from './dispatch-store'
import { waitingWorkflowRuns } from './workflow-attention'

import type { BergaReasonCode, BergaScope } from './dispatch-store'
import type { NuphosTeamRole } from '@/lib/identity/types'

const DAY = 24 * 60 * 60_000
const WINDOW_MS = 7 * DAY
const KEPT = 50
const DETAIL = 300

/** Something that failed or stopped on its own and waits for the person to look at it. */
export type BergaAttentionItem = {
  /** Stable for the case and its round: a Task that fails again, or a routine paused again, is a new item. */
  key: string
  kind:
    | 'task_failed'
    | 'step_blocked'
    | 'routine_paused'
    | 'routine_reconnect'
    | 'autopilot_paused'
    | 'autopilot_review'
    | 'page_check'
    | 'workflow_waiting'
    | 'workflow_repair'
    | 'workflow_failed'
  title: string
  /** Unread notices behind an automatic-check pause. */
  unread?: number
  /** Automatic checks run and notices opened in the period behind the monthly question. */
  scans?: number
  opened?: number
  checkDay?: 14 | 28
  detail?: string
  reasonCode?: BergaReasonCode
  /** The conversation that holds the case: the failed Task, or where the routine posts. */
  sessionId?: string
  /** The project of a workflow that waits for a person. */
  projectId?: string
  /** The workflow run that waits for a person. */
  runId?: string
  /** The Agent step feeding this approval has a verified receipt for a withheld result. */
  resultWithheld?: true
  triggerId?: string
  configRevision?: number
  routineId?: string
  recoveryId?: string
  routineReconnect?: 'waiting' | 'ready' | 'check'
  at: string
}

/** The Tasks of BERGA requests that closed as failed or blocked, with the reason the request holds. */
async function failedSteps(scope: BergaScope, since: Date): Promise<BergaAttentionItem[]> {
  const statuses = config.mexericaBergaOutcomes ? ['failed', 'blocked'] : ['failed']
  const requests = await bergaRequests()
    .find({ ...scope, 'steps.status': { $in: statuses }, updatedAt: { $gte: since } })
    .sort({ updatedAt: -1 })
    .limit(KEPT)
    .toArray()

  return requests.flatMap((request) =>
    request.steps
      .filter((step) => step.prepared && statuses.includes(step.status))
      .map((step) => {
        const blocked = step.status === 'blocked'
        const detail = step.reason ?? step.outcome?.summary ?? step.summary

        return {
          key: `step:${request._id}:${String(step.index)}`,
          kind: blocked ? ('step_blocked' as const) : ('task_failed' as const),
          title: step.title,
          ...(detail ? { detail: clip(detail, DETAIL) } : {}),
          ...(step.reasonCode ? { reasonCode: step.reasonCode } : {}),
          sessionId: step.sessionId,
          at: (step.finishedAt ?? request.updatedAt).toISOString(),
        }
      }),
  )
}

/** The person's own Tasks whose latest report says they failed, outside a BERGA request. */
async function failedReports(scope: BergaScope, since: Date): Promise<BergaAttentionItem[]> {
  const rows = await agentConversations()
    .find(
      {
        ...scope,
        ...NOT_A_BOT,
        archivedAt: { $exists: false },
        parentSessionId: { $exists: true },
        'taskReport.status': 'failed',
        'taskReport.at': { $gte: since },
      },
      { projection: { sessionId: 1, title: 1, taskReport: 1 } },
    )
    .sort({ 'taskReport.at': -1 })
    .limit(KEPT)
    .toArray()

  return rows.flatMap((row) =>
    row.taskReport
      ? [
          {
            key: `task:${row.sessionId}:${row.taskReport.id}`,
            kind: 'task_failed' as const,
            title: row.title,
            detail: clip(row.taskReport.summary, DETAIL),
            sessionId: row.sessionId,
            at: row.taskReport.at.toISOString(),
          },
        ]
      : [],
  )
}

/** The person's routines that the server paused itself: they stay paused until someone resumes them. */
async function pausedRoutines(scope: BergaScope): Promise<BergaAttentionItem[]> {
  const triggers = await agentTriggers()
    .find({
      ...scope,
      enabled: false,
      $or: [{ autoPausedAt: { $exists: true } }, { executionAuthorizationStatus: 'invalid' }],
    })
    .sort({ updatedAt: -1 })
    .limit(KEPT)
    .toArray()

  return triggers.map((trigger) => {
    const sessionId = trigger.targetSessionId ?? trigger.sourceContext?.sessionId
    const reason = trigger.autoPauseReason ?? trigger.executionAuthorizationError

    return {
      key: `routine:${String(trigger._id)}:${String(trigger.configRevision ?? 0)}`,
      kind: 'routine_paused' as const,
      title: trigger.name,
      ...(reason ? { detail: clip(reason, DETAIL) } : {}),
      ...(trigger._id && {
        triggerId: trigger._id.toHexString(),
        configRevision: trigger.configRevision ?? 0,
      }),
      ...(sessionId ? { sessionId } : {}),
      at: (
        trigger.autoPausedAt ??
        trigger.executionAuthorizationCheckedAt ??
        trigger.updatedAt
      ).toISOString(),
    }
  })
}

/** The person's automatic checks: paused over unread notices, or asking to be kept or paused. */
async function autopilotAttention(scope: BergaScope): Promise<BergaAttentionItem[]> {
  if (!config.mexericaBergaAutopilot.schedulerEnabled) return []
  const doc = await autopilotSettings().findOne({
    ...normalizeAutopilotScope(scope),
    scheduleEnabled: true,
  })

  if (doc?.reviewAsk && !doc.paused) {
    const { at: askedAt, scans, opened } = doc.reviewAsk
    const at = askedAt.toISOString()

    return [
      {
        key: `autopilot-review:${at}`,
        kind: 'autopilot_review',
        title: 'Automatic checks',
        scans,
        opened,
        at,
      },
    ]
  }
  if (!doc?.paused || doc.pausedReason !== 'unread_notices' || !doc.pausedAt) return []
  const at = doc.pausedAt.toISOString()

  return [
    {
      key: `autopilot:${at}`,
      kind: 'autopilot_paused',
      title: 'Automatic checks',
      ...(doc.pausedUnread === undefined ? {} : { unread: doc.pausedUnread }),
      at,
    },
  ]
}

/**
 * What waits on the person because it failed, was paused or needs approval, newest first.
 * Nothing is stored: a Task leaves it when it reports again or is archived, and a routine when it
 * is resumed or deleted.
 */
export async function listBergaAttention(
  scope: BergaScope,
  role?: NuphosTeamRole,
): Promise<BergaAttentionItem[]> {
  const since = new Date(Date.now() - WINDOW_MS)
  const [steps, reports, routines, autopilot, waiting, pageChecks, reconnects] = await Promise.all([
    failedSteps(scope, since),
    failedReports(scope, since),
    pausedRoutines(scope),
    autopilotAttention(scope),
    waitingWorkflowRuns(scope, role),
    pageOutcomeReminders(scope).catch(() => []),
    waitingRoutineReconnects(scope),
  ])
  const inRequests = new Set(steps.map((item) => item.sessionId))
  const sessionIds = [...new Set(steps.flatMap((item) => item.sessionId ?? []))]
  const archived = new Set(
    (
      await agentConversations()
        .find(
          { ...scope, sessionId: { $in: sessionIds }, archivedAt: { $exists: true } },
          { projection: { sessionId: 1 } },
        )
        .toArray()
    ).map((row) => row.sessionId),
  )

  const priority = (item: BergaAttentionItem) => {
    if (item.kind === 'task_failed') return 1

    return item.kind === 'routine_paused' || item.kind === 'autopilot_paused' ? 2 : 0
  }

  return [
    ...steps.filter((item) => !archived.has(item.sessionId ?? '')),
    ...reports.filter((item) => !inRequests.has(item.sessionId)),
    ...routines,
    ...autopilot,
    ...waiting,
    ...pageChecks,
    ...reconnects,
  ]
    .sort((a, b) => b.at.localeCompare(a.at) || priority(a) - priority(b))
    .slice(0, KEPT)
}
