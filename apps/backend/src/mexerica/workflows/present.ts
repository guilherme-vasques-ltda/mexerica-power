// Workflows (MEP-1389): what a viewer reads of a workflow and of its runs.
import { sanitizeScheduledGateForRead } from '@/mexerica/scheduled-gate'
import { config } from '@/config'

import { cancelledStageView } from './cancel'
import { presentConfirmation } from './confirmation/present'
import { liveConfirmationSource } from './confirmation/source'
import { presentPersonQuestion } from './person-question-view'
import { failureView, mayGuide } from './recovery'
import { isRepairPrivate, repairView } from './repair/view'
import { reviewReturnTarget } from './review-return'

import type { StageDef, WorkflowDefinition } from './policy'
import type { QueueWait } from './queue-capacity'
import type { RunViewer } from './recovery'
import type { WorkflowRun } from './store'

function presentStage(stage: StageDef) {
  return stage.kind === 'gate_check'
    ? { ...stage, gate: sanitizeScheduledGateForRead(stage.gate) }
    : { ...stage }
}

export function presentWorkflow(definition: WorkflowDefinition) {
  return {
    id: definition._id.toHexString(),
    projectId: definition.projectId,
    name: definition.name,
    sessionId: definition.sessionId,
    createdBy: definition.createdBy,
    enabled: definition.enabled,
    revision: definition.revision,
    maxConcurrentRuns: definition.maxConcurrentRuns,
    maxAttemptsPerStage: definition.maxAttemptsPerStage,
    maxTokensPerRun: definition.maxTokensPerRun ?? null,
    stages: definition.stages.map(presentStage),
    createdAt: definition.createdAt.toISOString(),
    updatedAt: definition.updatedAt.toISOString(),
  }
}

/** The labels and order of this run, never a newer definition or the raw configuration. */
function runStage(
  stage: StageDef,
  showInstructions: boolean,
  showPrompt: boolean,
  onReturn?: string,
) {
  const { key, title, timeoutMinutes, kind } = stage
  const base = { key, title, timeoutMinutes }

  switch (kind) {
    case 'human_approval':
      return {
        ...base,
        kind,
        prompt: showPrompt ? stage.prompt : '',
        onReject: stage.onReject ?? null,
        ...(onReturn ? { onReturn } : {}),
      }
    case 'agent_step':
      return { ...base, kind, instructions: showInstructions ? stage.instructions : '' }
    case 'gate_check':
      return { ...base, kind, gate: {} }
    case 'notify':
      return { ...base, kind, message: '' }
    case 'confirmation_wait':
      return { ...base, kind }
    case 'repair_action':
      return { ...base, kind, action: stage.action }
  }
}

export function presentRun(
  workflowRun: WorkflowRun,
  now: Date,
  viewer: RunViewer,
  queueWait?: QueueWait,
  sourceRevision?: number,
) {
  const viewerId = viewer.userId
  const hidden = isRepairPrivate(workflowRun, viewerId)
  const failure = failureView(workflowRun, viewer)
  const handoff = failure?.choices.includes('handoff') ? failure.stageKey : undefined
  const { stages } = workflowRun.definitionSnapshot
  const waitingApproval =
    !hidden &&
    workflowRun.status === 'waiting_approval' &&
    stages[workflowRun.stageIndex]?.kind === 'human_approval'
  const target =
    waitingApproval && viewer.canDecide && viewer.canGuide && config.mexericaWorkflowReviewReturn
      ? reviewReturnTarget(stages, workflowRun.stageIndex)
      : undefined

  return {
    id: workflowRun._id.toHexString(),
    projectId: workflowRun.projectId,
    workflowId: workflowRun.workflowId.toHexString(),
    workflowRevision: workflowRun.workflowRevision,
    ...(waitingApproval ? { approvalVersion: workflowRun.version } : {}),
    stages: stages.map((stage, index) =>
      runStage(
        stage,
        stage.key === handoff,
        !hidden && index === workflowRun.stageIndex,
        index === workflowRun.stageIndex ? target?.key : undefined,
      ),
    ),
    receipts: hidden
      ? []
      : (workflowRun.receipts ?? []).map(({ stageKey, at, status, output }) => ({
          stageKey,
          at: at.toISOString(),
          status,
          output: status === 'recorded' ? output : null,
        })),
    status: workflowRun.status,
    ...(workflowRun.status === 'queued' && queueWait ? { queueWait } : {}),
    stageIndex: workflowRun.stageIndex,
    attempt: workflowRun.attempt,
    input: hidden ? null : (workflowRun.input ?? null),
    lastOutput: hidden ? null : (workflowRun.lastOutput ?? null),
    lastVerdict: hidden ? null : (workflowRun.lastVerdict ?? null),
    tokens: workflowRun.tokens,
    reason: workflowRun.reason ?? null,
    cancelledStage: cancelledStageView(workflowRun.cancelledStage, now),
    failure,
    ...presentConfirmation(workflowRun, viewer, !hidden, now, sourceRevision),
    setAside: (workflowRun.setAside ?? []).map(({ stageKey, choice }) => ({ stageKey, choice })),
    stepBots: (workflowRun.stepBots ?? []).map(({ stageKey, sessionId, userId }) => ({
      stageKey,
      sessionId: userId === viewerId ? sessionId : null,
    })),
    repair: repairView(workflowRun, viewerId),
    queuedAt: workflowRun.queuedAt.toISOString(),
    stageStartedAt: workflowRun.stageStartedAt.toISOString(),
    stageDeadlineAt: workflowRun.stageDeadlineAt?.toISOString() ?? null,
    endedAt: workflowRun.endedAt?.toISOString() ?? null,
    createdAt: workflowRun.createdAt.toISOString(),
    updatedAt: workflowRun.updatedAt.toISOString(),
  }
}

/** Resolve the current source before showing a buffered confirmation as usable. */
export async function presentLiveRun(
  run: WorkflowRun,
  now: Date,
  viewer: RunViewer,
  queueWait?: QueueWait,
) {
  const stage = run.definitionSnapshot.stages[run.stageIndex]
  const guideReview =
    config.mexericaWorkflowReviewReturn &&
    viewer.canDecide &&
    run.status === 'waiting_approval' &&
    reviewReturnTarget(run.definitionSnapshot.stages, run.stageIndex)
  const source =
    stage?.kind === 'confirmation_wait' &&
    ['queued', 'running'].includes(run.status) &&
    !isRepairPrivate(run, viewer.userId) &&
    run.confirmationReceipts?.some(
      (row) =>
        row.stageKey === stage.key && (row.status === 'received' || row.status === 'needs_review'),
    )
      ? await liveConfirmationSource(
          stage.triggerId,
          run.teamId,
          run.definitionSnapshot.createdBy,
          now,
        )
      : null

  const permissions = guideReview
    ? { ...viewer, canGuide: await mayGuide({ ...run, stageIndex: 0 }, viewer.userId) }
    : viewer

  return {
    ...presentRun(
      run,
      now,
      permissions,
      queueWait,
      source ? (source.configRevision ?? 0) : undefined,
    ),
    ...(await presentPersonQuestion(run, viewer)),
  }
}
