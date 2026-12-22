import { config } from '@/config'
import { NOT_A_BOT } from '@/lib/agent/db/read-state'
import { agentConversations } from '@/lib/agent/db/shared'
import { agentTriggers } from '@/lib/agent/trigger-db'
import { projects } from '@/mexerica/projects/store'
import { canDecideOnRun } from '@/mexerica/workflows/management'
import { currentStep } from '@/mexerica/workflows/repair/machine'
import { workflowRuns, workflows } from '@/mexerica/workflows/store'

import { autopilotSettings, normalizeAutopilotScope } from './autopilot-settings'
import { bergaRequests, clip } from './dispatch-store'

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
    | 'autopilot_paused'
    | 'autopilot_review'
    | 'workflow_waiting'
    | 'workflow_repair'
  title: string
  /** Unread notices behind an automatic-check pause. */
  unread?: number
  /** Automatic checks run and notices opened in the period behind the monthly question. */
  scans?: number
  opened?: number
  detail?: string
  reasonCode?: BergaReasonCode
  /** The conversation that holds the case: the failed Task, or where the routine posts. */
  sessionId?: string
  /** The project of a workflow waiting for approval. */
  projectId?: string
  /** The workflow run waiting for approval. */
  runId?: string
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
    .find({ ...scope, enabled: false, executionAuthorizationStatus: 'invalid' })
    .sort({ updatedAt: -1 })
    .limit(KEPT)
    .toArray()

  return triggers.map((trigger) => {
    const sessionId = trigger.targetSessionId ?? trigger.sourceContext?.sessionId

    return {
      key: `routine:${String(trigger._id)}:${String(trigger.configRevision ?? 0)}`,
      kind: 'routine_paused' as const,
      title: trigger.name,
      ...(trigger.executionAuthorizationError
        ? { detail: clip(trigger.executionAuthorizationError, DETAIL) }
        : {}),
      ...(sessionId ? { sessionId } : {}),
      at: (trigger.executionAuthorizationCheckedAt ?? trigger.updatedAt).toISOString(),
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

/** Workflow runs waiting for approval in projects this person can decide on; none without a team role. */
async function waitingWorkflowRuns(
  scope: BergaScope,
  role?: NuphosTeamRole,
): Promise<BergaAttentionItem[]> {
  if (!config.mexericaWorkflows || role === undefined) return []
  const projectIds = await workflowRuns().distinct('projectId', {
    teamId: scope.teamId,
    status: 'waiting_approval',
  })

  if (projectIds.length === 0) return []
  const allowed = (
    await projects()
      .find({ teamId: scope.teamId, _id: { $in: projectIds } })
      .toArray()
  )
    .filter((project) => canDecideOnRun(project, scope.userId, role))
    .map((project) => project._id)

  if (allowed.length === 0) return []
  const relevant = await workflowRuns()
    .find({
      teamId: scope.teamId,
      status: 'waiting_approval',
      projectId: { $in: allowed },
      $or: [{ repair: { $exists: false } }, { 'repair.ownerUserId': scope.userId }],
    })
    .sort({ stageStartedAt: -1, _id: -1 })
    .limit(KEPT)
    .toArray()

  if (relevant.length === 0) return []
  const definitions = await workflows()
    .find({
      teamId: scope.teamId,
      _id: { $in: [...new Set(relevant.map((run) => run.workflowId))] },
    })
    .toArray()
  const byId = new Map(definitions.map((definition) => [String(definition._id), definition]))

  return relevant.flatMap((run) => {
    const definition = byId.get(String(run.workflowId))

    if (!definition) return []
    const stage = run.definitionSnapshot.stages[run.stageIndex]
    const step = run.repair && currentStep(run)
    const prompt = stage?.kind === 'human_approval' ? stage.prompt : step?.preview?.name
    const round = step ? `:${step.phase}:${String(step.preview?.version ?? 0)}` : ''

    return [
      {
        key: `workflow:${run._id.toHexString()}:${String(run.stageIndex)}:${String(run.attempt)}${round}`,
        // A repair is approved on its card, for the version shown there. An app that only knows how
        // to approve from the list drops a kind it does not know.
        kind: run.repair ? ('workflow_repair' as const) : ('workflow_waiting' as const),
        title: definition.name,
        ...(prompt ? { detail: clip(prompt, DETAIL) } : {}),
        sessionId: definition.sessionId,
        projectId: run.projectId,
        runId: run._id.toHexString(),
        at: run.stageStartedAt.toISOString(),
      },
    ]
  })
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
  const [steps, reports, routines, autopilot, waiting] = await Promise.all([
    failedSteps(scope, since),
    failedReports(scope, since),
    pausedRoutines(scope),
    autopilotAttention(scope),
    waitingWorkflowRuns(scope, role),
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
  ]
    .sort((a, b) => b.at.localeCompare(a.at) || priority(a) - priority(b))
    .slice(0, KEPT)
}
