// Workflows (MEP-1389): what a viewer reads of a workflow and of its runs.
import { sanitizeScheduledGateForRead } from '@/mexerica/scheduled-gate'

import { cancelledStageView } from './cancel'
import { isRepairPrivate, repairView } from './repair/view'

import type { StageDef, WorkflowDefinition } from './policy'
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

export function presentRun(workflowRun: WorkflowRun, now: Date, viewerId: string) {
  const hidden = isRepairPrivate(workflowRun, viewerId)

  return {
    id: workflowRun._id.toHexString(),
    projectId: workflowRun.projectId,
    workflowId: workflowRun.workflowId.toHexString(),
    status: workflowRun.status,
    stageIndex: workflowRun.stageIndex,
    attempt: workflowRun.attempt,
    input: hidden ? null : (workflowRun.input ?? null),
    lastOutput: hidden ? null : (workflowRun.lastOutput ?? null),
    lastVerdict: hidden ? null : (workflowRun.lastVerdict ?? null),
    tokens: workflowRun.tokens,
    reason: workflowRun.reason ?? null,
    cancelledStage: cancelledStageView(workflowRun.cancelledStage, now),
    repair: repairView(workflowRun, viewerId),
    queuedAt: workflowRun.queuedAt.toISOString(),
    stageStartedAt: workflowRun.stageStartedAt.toISOString(),
    stageDeadlineAt: workflowRun.stageDeadlineAt?.toISOString() ?? null,
    endedAt: workflowRun.endedAt?.toISOString() ?? null,
    createdAt: workflowRun.createdAt.toISOString(),
    updatedAt: workflowRun.updatedAt.toISOString(),
  }
}
