// Workflows (MEP-1389) as the app calls them: the same project bridge `projects/client.ts`
// uses, with operations main turns into workflow routes. Failures keep the HTTP status and the
// server code so the page says what happened in words.
import { ProjectBridgeError, projectRequest as request } from '../project-bridge.ts'

import { isWorkflowId } from './contract.ts'
import { parseHandoffPreview } from './parse-recovery.ts'
import { parseStoppedAutomations } from './parse-repair.ts'
import {
  parseWorkflow,
  parseWorkflowList,
  parseWorkflowRun,
  parseWorkflowTemplates,
} from './parse.ts'

import type {
  HandoffPreviewRequest,
  RecoverAnswer,
  RunDecision,
  StoppedAutomation,
  Workflow,
  WorkflowDraft,
  WorkflowList,
  WorkflowRun,
  WorkflowTemplate,
} from './contract.ts'

export async function listWorkflows(teamId: string, projectId: string): Promise<WorkflowList> {
  const list = parseWorkflowList(await request(teamId, { kind: 'workflows', projectId }))

  if (!list) throw new Error('Invalid workflows response')

  return list
}

export async function listWorkflowTemplates(
  teamId: string,
  projectId: string,
): Promise<WorkflowTemplate[]> {
  return parseWorkflowTemplates(await request(teamId, { kind: 'workflowTemplates', projectId }))
}

/** The person's own automations of this project that stopped by themselves. */
export async function listStoppedAutomations(
  teamId: string,
  projectId: string,
): Promise<StoppedAutomation[]> {
  return parseStoppedAutomations(await request(teamId, { kind: 'stoppedAutomations', projectId }))
}

function workflowAnswer(value: unknown): Workflow {
  const workflow = parseWorkflow(value)

  if (!workflow) throw new ProjectBridgeError('Unexpected workflow answer', 0)

  return workflow
}

function runAnswer(value: unknown): WorkflowRun {
  const run = parseWorkflowRun(value)

  if (!run) throw new ProjectBridgeError('Unexpected workflow answer', 0)

  return run
}

const checkedId = (value: string): string => {
  if (!isWorkflowId(value)) throw new ProjectBridgeError('Invalid workflow request', 0)

  return value
}

export async function createWorkflow(
  teamId: string,
  projectId: string,
  draft: WorkflowDraft,
): Promise<Workflow> {
  return workflowAnswer(await request(teamId, { kind: 'createWorkflow', projectId, draft }))
}

export async function saveWorkflowDraft(
  teamId: string,
  projectId: string,
  workflowId: string,
  revision: number,
  draft: WorkflowDraft,
): Promise<Workflow> {
  return workflowAnswer(
    await request(teamId, {
      kind: 'saveWorkflowDraft',
      projectId,
      workflowId: checkedId(workflowId),
      revision,
      draft,
    }),
  )
}

export async function setWorkflowEnabled(
  teamId: string,
  projectId: string,
  workflowId: string,
  enabled: boolean,
  expectedRevision?: number,
): Promise<Workflow> {
  return workflowAnswer(
    await request(teamId, {
      kind: 'setWorkflowEnabled',
      projectId,
      workflowId: checkedId(workflowId),
      enabled,
      ...(expectedRevision !== undefined ? { expectedRevision } : {}),
    }),
  )
}

export async function removeWorkflow(
  teamId: string,
  projectId: string,
  workflowId: string,
): Promise<void> {
  await request(teamId, {
    kind: 'removeWorkflow',
    projectId,
    workflowId: checkedId(workflowId),
  })
}

export async function startWorkflowRun(
  teamId: string,
  projectId: string,
  workflowId: string,
  options: {
    expectedRevision?: number
    automationId?: string
    automationRevision?: number
    confirmationRequest?: string
    confirmationLink?: string
    input?: string
  } = {},
): Promise<WorkflowRun> {
  return runAnswer(
    await request(teamId, {
      kind: 'startWorkflowRun',
      projectId,
      workflowId: checkedId(workflowId),
      ...options,
    }),
  )
}

export async function decideWorkflowRun(
  teamId: string,
  projectId: string,
  runId: string,
  decision: RunDecision,
  version?: number,
): Promise<WorkflowRun> {
  return runAnswer(
    await request(teamId, {
      kind: 'decideWorkflowRun',
      projectId,
      runId: checkedId(runId),
      decision,
      ...(version === undefined ? {} : { version }),
    }),
  )
}

export async function recoverWorkflowRun(
  teamId: string,
  projectId: string,
  runId: string,
  answer: RecoverAnswer,
): Promise<WorkflowRun> {
  return runAnswer(
    await request(teamId, {
      kind: 'recoverWorkflowRun',
      projectId,
      runId: checkedId(runId),
      ...answer,
    }),
  )
}

export async function previewWorkflowHandoff(
  teamId: string,
  projectId: string,
  runId: string,
  answer: HandoffPreviewRequest,
) {
  const preview = parseHandoffPreview(
    await request(teamId, {
      kind: 'previewWorkflowHandoff',
      projectId,
      runId: checkedId(runId),
      ...answer,
    }),
  )

  if (!preview) throw new ProjectBridgeError('Unexpected handoff preview', 0)

  return preview
}

export async function pauseWorkflowRun(
  teamId: string,
  projectId: string,
  runId: string,
): Promise<WorkflowRun> {
  return runAnswer(
    await request(teamId, {
      kind: 'pauseWorkflowRun',
      projectId,
      runId: checkedId(runId),
    }),
  )
}

export async function resumeWorkflowRun(
  teamId: string,
  projectId: string,
  runId: string,
): Promise<WorkflowRun> {
  return runAnswer(
    await request(teamId, {
      kind: 'resumeWorkflowRun',
      projectId,
      runId: checkedId(runId),
    }),
  )
}

export async function cancelWorkflowRun(
  teamId: string,
  projectId: string,
  runId: string,
): Promise<WorkflowRun> {
  return runAnswer(
    await request(teamId, {
      kind: 'cancelWorkflowRun',
      projectId,
      runId: checkedId(runId),
    }),
  )
}

const hasCode = (code: string) => (error: unknown) =>
  error instanceof ProjectBridgeError && error.code === code

export const isRepairChanged = hasCode('repair_changed')
export const isRepairNotOwner = hasCode('repair_needs_owner')
export const isRepairConversationShared = hasCode('repair_conversation_shared')
export const isRepairOff = hasCode('repair_off')
export const isRepairBusy = hasCode('repair_busy')
export const isAutomationNotStopped = hasCode('automation_not_stopped')

export const isConfirmationSourceInvalid = hasCode('invalid_confirmation_source')
export const isConfirmationRequestInvalid = hasCode('invalid_confirmation_request')
export const isConfirmationOff = hasCode('confirmations_off')

export const isWorkflowCreatorGone = hasCode('workflow_creator_without_access')

export const isWorkflowDisabled = (error: unknown): boolean =>
  error instanceof ProjectBridgeError && error.code === 'workflow_disabled'

export const isTooManyRuns = (error: unknown): boolean =>
  error instanceof ProjectBridgeError && error.code === 'too_many_runs'

export const isWorkflowOpenRuns = (error: unknown): boolean =>
  error instanceof ProjectBridgeError && error.code === 'workflow_has_open_runs'

export const isWorkflowInvalidSession = (error: unknown): boolean =>
  error instanceof ProjectBridgeError && error.code === 'invalid_session'

export const isWorkflowConflict = (error: unknown): boolean =>
  error instanceof ProjectBridgeError &&
  (error.code === 'conflict' || error.code === 'illegal_transition')

export const isWorkflowForbidden = (error: unknown): boolean =>
  error instanceof ProjectBridgeError &&
  (error.status === 403 || error.code === 'forbidden' || error.code === 'project_people_only')

export const isWorkflowMissing = (error: unknown): boolean =>
  error instanceof ProjectBridgeError &&
  (error.status === 404 ||
    error.code === 'not_found' ||
    error.code === 'project_not_found' ||
    error.code === 'workflow_not_found' ||
    error.code === 'run_not_found')

export const isWorkflowAccessDenied = (error: unknown): boolean =>
  isWorkflowForbidden(error) || isWorkflowMissing(error)
