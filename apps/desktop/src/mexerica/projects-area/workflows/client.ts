// Workflows (MEP-1389) as the app calls them: the same project bridge `projects/client.ts`
// uses, with operations main turns into workflow routes. Failures keep the HTTP status and the
// server code so the page says what happened in words.
import { parseAtlasError } from '../../../api/errors.ts'

import { isWorkflowId } from './contract.ts'
import { parseStoppedAutomations } from './parse-repair.ts'
import {
  parseWorkflow,
  parseWorkflowList,
  parseWorkflowRun,
  parseWorkflowTemplates,
} from './parse.ts'

import type { ProjectOperation, ProjectResponse } from '../../projects/contract.ts'
import type {
  RecoverAnswer,
  RunDecision,
  StoppedAutomation,
  Workflow,
  WorkflowDraft,
  WorkflowList,
  WorkflowRun,
  WorkflowsOperation,
  WorkflowTemplate,
} from './contract.ts'

export class WorkflowsError extends Error {
  readonly status: number
  readonly code?: string

  constructor(message: string, status: number, code?: string) {
    super(message)
    this.name = 'WorkflowsError'
    this.status = status
    this.code = code
  }
}

type ProjectsApi = {
  mexericaProjects(team: string, op: ProjectOperation): Promise<ProjectResponse>
}

function projectsApi(): ProjectsApi {
  const api = window.api as ProjectsApi | undefined

  if (!api || typeof api.mexericaProjects !== 'function')
    throw new WorkflowsError('Projects unavailable', 0)

  return api
}

async function request(teamId: string, op: WorkflowsOperation): Promise<unknown> {
  const response = await projectsApi().mexericaProjects(teamId, op)

  if (!response.ok) {
    const parsed = parseAtlasError(new Error(response.message))

    throw new WorkflowsError(response.message, response.status, parsed.code)
  }

  return response.value
}

/** Whether this server offers project workflows; an older one says no. */
export async function workflowsEnabled(teamId: string): Promise<boolean> {
  try {
    const response = await projectsApi().mexericaProjects(teamId, { kind: 'capabilities' })

    if (!response.ok) return false
    const value = response.value as { projectWorkflows?: unknown } | null

    return value?.projectWorkflows === 1
  } catch {
    return false
  }
}

export async function listWorkflows(teamId: string, projectId: string): Promise<WorkflowList> {
  return parseWorkflowList(await request(teamId, { kind: 'workflows', projectId }))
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

  if (!workflow) throw new WorkflowsError('Unexpected workflow answer', 0)

  return workflow
}

function runAnswer(value: unknown): WorkflowRun {
  const run = parseWorkflowRun(value)

  if (!run) throw new WorkflowsError('Unexpected workflow answer', 0)

  return run
}

const checkedId = (value: string, pattern: (id: unknown) => id is string): string => {
  if (!pattern(value)) throw new WorkflowsError('Invalid workflow request', 0)

  return value
}

export async function createWorkflow(
  teamId: string,
  projectId: string,
  draft: WorkflowDraft,
): Promise<Workflow> {
  return workflowAnswer(await request(teamId, { kind: 'createWorkflow', projectId, draft }))
}

export async function setWorkflowEnabled(
  teamId: string,
  projectId: string,
  workflowId: string,
  enabled: boolean,
): Promise<Workflow> {
  return workflowAnswer(
    await request(teamId, {
      kind: 'setWorkflowEnabled',
      projectId,
      workflowId: checkedId(workflowId, isWorkflowId),
      enabled,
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
    workflowId: checkedId(workflowId, isWorkflowId),
  })
}

export async function startWorkflowRun(
  teamId: string,
  projectId: string,
  workflowId: string,
  options: { input?: string; automationId?: string } = {},
): Promise<WorkflowRun> {
  return runAnswer(
    await request(teamId, {
      kind: 'startWorkflowRun',
      projectId,
      workflowId: checkedId(workflowId, isWorkflowId),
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
      runId: checkedId(runId, isWorkflowId),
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
      runId: checkedId(runId, isWorkflowId),
      ...answer,
    }),
  )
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
      runId: checkedId(runId, isWorkflowId),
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
      runId: checkedId(runId, isWorkflowId),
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
      runId: checkedId(runId, isWorkflowId),
    }),
  )
}

const hasCode = (code: string) => (error: unknown) =>
  error instanceof WorkflowsError && error.code === code

export const isRepairChanged = hasCode('repair_changed')
export const isRepairNotOwner = hasCode('repair_needs_owner')
export const isRepairConversationShared = hasCode('repair_conversation_shared')
export const isRepairOff = hasCode('repair_off')
export const isRepairBusy = hasCode('repair_busy')
export const isAutomationNotStopped = hasCode('automation_not_stopped')

export const isWorkflowCreatorGone = hasCode('workflow_creator_without_access')

export const isWorkflowDisabled = (error: unknown): boolean =>
  error instanceof WorkflowsError && error.code === 'workflow_disabled'

export const isTooManyRuns = (error: unknown): boolean =>
  error instanceof WorkflowsError && error.code === 'too_many_runs'

export const isWorkflowOpenRuns = (error: unknown): boolean =>
  error instanceof WorkflowsError && error.code === 'workflow_has_open_runs'

export const isWorkflowInvalidSession = (error: unknown): boolean =>
  error instanceof WorkflowsError && error.code === 'invalid_session'

export const isWorkflowConflict = (error: unknown): boolean =>
  error instanceof WorkflowsError &&
  (error.code === 'conflict' || error.code === 'illegal_transition')

export const isWorkflowForbidden = (error: unknown): boolean =>
  error instanceof WorkflowsError &&
  (error.status === 403 || error.code === 'forbidden' || error.code === 'project_people_only')

export const isWorkflowMissing = (error: unknown): boolean =>
  error instanceof WorkflowsError &&
  (error.status === 404 ||
    error.code === 'not_found' ||
    error.code === 'project_not_found' ||
    error.code === 'workflow_not_found' ||
    error.code === 'run_not_found')
