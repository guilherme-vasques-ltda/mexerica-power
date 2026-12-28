// Workflows (MEP-1389): what a viewer reads of a workflow and of its runs.
import { sanitizeScheduledGateForRead } from '@/mexerica/scheduled-gate'

import { cancelledStageView } from './cancel'
import { failureView } from './recovery'
import { isRepairPrivate, repairView } from './repair/view'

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

export function presentRun(
  workflowRun: WorkflowRun,
  now: Date,
  viewer: RunViewer,
  queueWait?: QueueWait,
) {
  const viewerId = viewer.userId
  const hidden = isRepairPrivate(workflowRun, viewerId)

  return {
    id: workflowRun._id.toHexString(),
    projectId: workflowRun.projectId,
    workflowId: workflowRun.workflowId.toHexString(),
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
    failure: failureView(workflowRun, viewer),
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
