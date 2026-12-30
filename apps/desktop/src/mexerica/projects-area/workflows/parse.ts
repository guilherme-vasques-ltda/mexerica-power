import { parsePersonQuestion } from '../../../../shared/mexerica/project-workflows/person-question.ts'

import {
  isConfirmationReference,
  isWorkflowCancelledStage,
  isWorkflowId,
  isWorkflowProjectId,
  isWorkflowRepairAction,
  isWorkflowRunStatus,
  isWorkflowStageKind,
} from './contract.ts'
import { parseConfirmation } from './parse-confirmation.ts'
import { parseFailure, parseSetAside, parseStepBots } from './parse-recovery.ts'
import { parseRepair } from './parse-repair.ts'
import { parseReceipts, parseVerdict } from './parse-results.ts'

import type {
  Workflow,
  WorkflowList,
  WorkflowRun,
  WorkflowStage,
  WorkflowTemplate,
  WorkflowTemplateStage,
} from './contract.ts'

const STAGE_KEY = /^[a-z0-9][a-z0-9_-]{0,31}$/u
const RECORD = (value: unknown): Record<string, unknown> | null =>
  typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null
const text = (value: unknown): value is string => typeof value === 'string'
const nonEmpty = (value: unknown): value is string => text(value) && value.trim().length > 0
const nonNegative = (value: unknown): value is number =>
  Number.isSafeInteger(value) && (value as number) >= 0
const positive = (value: unknown): value is number =>
  Number.isSafeInteger(value) && (value as number) >= 1
const nullableText = (value: unknown): value is string | null => value === null || text(value)

function parseStage(value: unknown): WorkflowStage | null {
  const stage = RECORD(value)

  if (
    !stage ||
    !text(stage.key) ||
    !STAGE_KEY.test(stage.key) ||
    !nonEmpty(stage.title) ||
    !nonEmpty(stage.kind) ||
    !positive(stage.timeoutMinutes)
  )
    return null
  const base = { key: stage.key, title: stage.title, timeoutMinutes: stage.timeoutMinutes }

  if (!isWorkflowStageKind(stage.kind)) return { ...base, kind: 'unknown' }
  if (stage.kind === 'repair_action')
    return isWorkflowRepairAction(stage.action)
      ? { ...base, kind: stage.kind, action: stage.action }
      : { ...base, kind: 'unknown' }
  if (stage.kind === 'agent_step')
    return text(stage.instructions)
      ? { ...base, kind: stage.kind, instructions: stage.instructions }
      : null
  if (stage.kind === 'notify')
    return text(stage.message) ? { ...base, kind: stage.kind, message: stage.message } : null
  if (stage.kind === 'human_approval') {
    if (!text(stage.prompt)) return null

    return {
      ...base,
      kind: stage.kind,
      prompt: stage.prompt,
      ...(nullableText(stage.onReject) ? { onReject: stage.onReject } : {}),
      ...(text(stage.onReturn) && STAGE_KEY.test(stage.onReturn)
        ? { onReturn: stage.onReturn }
        : {}),
    }
  }
  if (stage.kind === 'confirmation_wait')
    return isWorkflowId(stage.triggerId) && isConfirmationReference(stage.event)
      ? { ...base, kind: stage.kind, triggerId: stage.triggerId, event: stage.event }
      : { ...base, kind: stage.kind }
  const gate = RECORD(stage.gate)

  return gate ? { ...base, kind: stage.kind, gate } : null
}

function parseStages(value: unknown): WorkflowStage[] {
  if (!Array.isArray(value) || value.length === 0) return []
  const stages = value.flatMap((entry: unknown) => {
    const stage = parseStage(entry)

    return stage ? [stage] : []
  })

  return stages.length === value.length ? stages : []
}

/** A workflow as the server sent it, or null when it does not fit. */
export function parseWorkflow(value: unknown): Workflow | null {
  const workflow = RECORD(value)

  if (
    !workflow ||
    !isWorkflowId(workflow.id) ||
    !isWorkflowProjectId(workflow.projectId) ||
    !nonEmpty(workflow.name) ||
    !nonEmpty(workflow.sessionId) ||
    !text(workflow.createdBy) ||
    typeof workflow.enabled !== 'boolean' ||
    !positive(workflow.revision) ||
    !positive(workflow.maxConcurrentRuns) ||
    !positive(workflow.maxAttemptsPerStage) ||
    !(workflow.maxTokensPerRun === null || positive(workflow.maxTokensPerRun)) ||
    !text(workflow.createdAt) ||
    !text(workflow.updatedAt)
  )
    return null
  const stages = parseStages(workflow.stages)

  if (stages.length === 0) return null

  return {
    id: workflow.id,
    projectId: workflow.projectId,
    name: workflow.name,
    sessionId: workflow.sessionId,
    createdBy: workflow.createdBy,
    enabled: workflow.enabled,
    revision: workflow.revision,
    maxConcurrentRuns: workflow.maxConcurrentRuns,
    maxAttemptsPerStage: workflow.maxAttemptsPerStage,
    maxTokensPerRun: workflow.maxTokensPerRun,
    stages,
    createdAt: workflow.createdAt,
    updatedAt: workflow.updatedAt,
  }
}

/** Only a legacy response may use the current definition. Never guess a missing original. */
function runDetails(run: Record<string, unknown>, privateRepair: boolean) {
  if (!('workflowRevision' in run || 'stages' in run || 'receipts' in run)) return {}
  const stages = parseStages(run.stages)

  if (
    !positive(run.workflowRevision) ||
    new Set(stages.map((stage) => stage.key)).size !== stages.length
  )
    return { stages: [] }

  return {
    workflowRevision: run.workflowRevision,
    stages,
    ...(privateRepair ? {} : { receipts: parseReceipts(run.receipts, stages) }),
  }
}

/** A run as the server sent it, or null when it does not fit. */
export function parseWorkflowRun(value: unknown): WorkflowRun | null {
  const run = RECORD(value)

  if (
    !run ||
    !isWorkflowId(run.id) ||
    !isWorkflowProjectId(run.projectId) ||
    !isWorkflowId(run.workflowId) ||
    !isWorkflowRunStatus(run.status) ||
    !nonNegative(run.stageIndex) ||
    !nonNegative(run.attempt) ||
    !nullableText(run.input) ||
    !nullableText(run.lastOutput) ||
    !nonNegative(run.tokens) ||
    !nullableText(run.reason) ||
    !text(run.queuedAt) ||
    (run.stageStartedAt != null && !text(run.stageStartedAt)) ||
    !nullableText(run.stageDeadlineAt) ||
    !nullableText(run.endedAt) ||
    !text(run.createdAt) ||
    !text(run.updatedAt)
  )
    return null
  const lastVerdict =
    run.lastVerdict === null || run.lastVerdict === undefined ? null : parseVerdict(run.lastVerdict)

  if (run.lastVerdict !== null && run.lastVerdict !== undefined && !lastVerdict) return null
  const repair = parseRepair(run.repair)
  const personQuestion = parsePersonQuestion(run.personQuestion)
  const failure = parseFailure(run.failure)
  const setAside = parseSetAside(run.setAside)
  const stepBots = parseStepBots(run.stepBots)

  return {
    id: run.id,
    projectId: run.projectId,
    workflowId: run.workflowId,
    ...(run.status === 'waiting_approval' && nonNegative(run.approvalVersion)
      ? { approvalVersion: run.approvalVersion }
      : {}),
    ...runDetails(run, repair?.mine === false),
    ...parseConfirmation(run),
    status: run.status,
    ...(run.status === 'queued' &&
    (run.queueWait === 'team_capacity' || run.queueWait === 'workflow_capacity')
      ? { queueWait: run.queueWait }
      : {}),
    stageIndex: run.stageIndex,
    attempt: run.attempt,
    input: run.input,
    lastOutput: run.lastOutput,
    lastVerdict,
    tokens: run.tokens,
    reason: run.reason,
    ...(isWorkflowCancelledStage(run.cancelledStage) ? { cancelledStage: run.cancelledStage } : {}),
    ...(repair ? { repair } : {}),
    ...(personQuestion ? { personQuestion } : {}),
    ...(failure ? { failure } : {}),
    ...(setAside.length > 0 ? { setAside } : {}),
    ...(stepBots.length > 0 ? { stepBots } : {}),
    queuedAt: run.queuedAt,
    stageStartedAt: run.stageStartedAt ?? '',
    stageDeadlineAt: run.stageDeadlineAt,
    endedAt: run.endedAt,
    createdAt: run.createdAt,
    updatedAt: run.updatedAt,
  }
}

/** The workflow list and its runs, keeping only well-formed entries. */
export function parseWorkflowList(value: unknown): WorkflowList | null {
  const data = RECORD(value)

  if (!Array.isArray(data?.workflows)) return null
  const runs = Array.isArray(data?.runs) ? data.runs : []
  const workflows = data.workflows.flatMap((entry: unknown) => {
    const workflow = parseWorkflow(entry)

    return workflow ? [workflow] : []
  })

  return {
    workflows,
    unreadableWorkflows: data.workflows.length - workflows.length,
    ...(data?.library === 1 ? { library: { canEdit: data.canEdit === true } } : {}),
    runs: runs.flatMap((entry: unknown) => {
      const run = parseWorkflowRun(entry)

      return run ? [run] : []
    }),
  }
}

function parseTemplateStage(value: unknown): WorkflowTemplateStage | null {
  const stage = RECORD(value)

  if (
    !stage ||
    !text(stage.key) ||
    !STAGE_KEY.test(stage.key) ||
    !nonEmpty(stage.title) ||
    !isWorkflowStageKind(stage.kind) ||
    !positive(stage.timeoutMinutes) ||
    (stage.kind === 'repair_action' && !isWorkflowRepairAction(stage.action))
  )
    return null

  return {
    key: stage.key,
    title: stage.title,
    kind: stage.kind,
    timeoutMinutes: stage.timeoutMinutes,
    ...(isWorkflowRepairAction(stage.action) ? { action: stage.action } : {}),
    ...(stage.kind === 'human_approval' && text(stage.onReturn) && STAGE_KEY.test(stage.onReturn)
      ? { onReturn: stage.onReturn }
      : {}),
  }
}

/** The starter templates, keeping only well-formed entries. */
export function parseWorkflowTemplates(value: unknown): WorkflowTemplate[] {
  const list = RECORD(value)?.templates

  if (!Array.isArray(list)) return []

  return list.flatMap((entry: unknown) => {
    const template = RECORD(entry)

    if (!template || !nonEmpty(template.id) || !nonEmpty(template.title)) return []
    const stages = Array.isArray(template.stages) ? template.stages : []

    const parsed = stages.flatMap((stage: unknown) => {
      const item = parseTemplateStage(stage)

      return item ? [item] : []
    })

    if (parsed.length === 0 || parsed.length !== stages.length) return []

    return [{ id: template.id, title: template.title, stages: parsed }]
  })
}
