// Project workflows (MEP-1389): shared by the renderer and main, which routes these operations.
import { boundedInput, draftValue, fail } from './input.ts'
import {
  GUIDANCE_LIMIT,
  isConfirmationLink,
  isConfirmationReference,
  isRecoverChoice,
  isRunDecision,
  isWorkflowsOperation,
  WORKFLOW_LIMITS,
} from './model.ts'

import type { WorkflowsOperation } from './model.ts'

const SEGMENT = /^[\w.:-]{1,128}$/u
const PROJECT_ID = /^[a-f0-9-]{36}$/u
const OBJECT_ID = /^[a-f0-9]{24}$/u

const uuid = (value: unknown): string =>
  typeof value === 'string' && PROJECT_ID.test(value) ? value : fail('Invalid id')
const objectId = (value: unknown): string =>
  typeof value === 'string' && OBJECT_ID.test(value) ? value : fail('Invalid id')
const sessionIdValue = (value: unknown): value is string =>
  typeof value === 'string' && value.trim() !== '' && value.length <= WORKFLOW_LIMITS.sessionId
const teamIdValue = (value: unknown): string =>
  typeof value === 'string' && SEGMENT.test(value) ? value : fail('Invalid id')

const RUN_ACTION: Record<'pauseWorkflowRun' | 'resumeWorkflowRun' | 'cancelWorkflowRun', string> = {
  pauseWorkflowRun: 'pause',
  resumeWorkflowRun: 'resume',
  cancelWorkflowRun: 'cancel',
}

const baseOf = (teamId: string, projectId: string) =>
  `/teams/${encodeURIComponent(teamIdValue(teamId))}/mexerica-projects/${uuid(projectId)}/workflows`
const workflowPath = (base: string, workflowId: string) => `${base}/${objectId(workflowId)}`
const runPath = (base: string, runId: string) => `${base}/runs/${objectId(runId)}`

function reviewedVersion(expectedRevision?: number) {
  if (expectedRevision === undefined) return {}
  if (!Number.isSafeInteger(expectedRevision) || expectedRevision < 1) fail('Invalid revision')

  return { expectedRevision }
}

/** The authenticated route for a workflow operation; the renderer's value is checked. */
export function workflowsRequest(
  teamId: string,
  op: WorkflowsOperation,
): { method: 'GET' | 'POST' | 'PATCH' | 'DELETE'; path: string; body?: unknown } {
  const unchecked = op as WorkflowsOperation | null | undefined

  if (!unchecked) throw new Error('Invalid workflow request')
  if (unchecked.kind === 'confirmationWaits') {
    if (!sessionIdValue(unchecked.sessionId)) fail('Invalid conversation')
    const team = encodeURIComponent(teamIdValue(teamId))
    const session = encodeURIComponent(unchecked.sessionId)

    return { method: 'GET', path: `/teams/${team}/mexerica-projects/confirmation-waits/${session}` }
  }
  const base = baseOf(teamId, unchecked.projectId)

  if (unchecked.kind === 'workflows') return { method: 'GET', path: base }
  if (unchecked.kind === 'workflowTemplates')
    return { method: 'GET', path: `${base}/workflow-templates` }
  if (unchecked.kind === 'stoppedAutomations')
    return { method: 'GET', path: `${base}/stopped-automations` }
  if (unchecked.kind === 'createWorkflow')
    return { method: 'POST', path: base, body: draftValue(unchecked.draft) }
  if (unchecked.kind === 'saveWorkflowDraft') {
    const { revision } = unchecked

    if (!Number.isSafeInteger(revision) || revision < 1) fail('Invalid revision')
    const { name, stages } = draftValue(unchecked.draft)

    return {
      method: 'PATCH',
      path: workflowPath(base, unchecked.workflowId),
      body: { revision, name, stages },
    }
  }
  if (unchecked.kind === 'setWorkflowEnabled') {
    if (typeof unchecked.enabled !== 'boolean') fail('Invalid enabled')

    return {
      method: 'PATCH',
      path: workflowPath(base, unchecked.workflowId),
      body: {
        enabled: unchecked.enabled,
        ...reviewedVersion(unchecked.expectedRevision),
      },
    }
  }
  if (unchecked.kind === 'removeWorkflow')
    return { method: 'DELETE', path: workflowPath(base, unchecked.workflowId) }
  if (unchecked.kind === 'startWorkflowRun') {
    const { input, automationId, automationRevision, confirmationRequest, expectedRevision } =
      unchecked
    const { confirmationLink } = unchecked

    if (confirmationRequest !== undefined && !isConfirmationReference(confirmationRequest))
      fail('Invalid confirmation request')
    if (confirmationLink !== undefined && !isConfirmationLink(confirmationLink))
      fail('Invalid confirmation link')
    if (
      automationRevision !== undefined &&
      (!automationId || !Number.isSafeInteger(automationRevision) || automationRevision < 0)
    )
      fail('Invalid automation revision')

    return {
      method: 'POST',
      path: `${workflowPath(base, unchecked.workflowId)}/runs`,
      body: {
        ...reviewedVersion(expectedRevision),
        ...(input === undefined ? {} : { input: boundedInput(input) }),
        ...(confirmationRequest === undefined ? {} : { confirmationRequest }),
        ...(confirmationLink === undefined ? {} : { confirmationLink }),
        ...(automationRevision === undefined ? {} : { automationRevision }),
        ...(automationId === undefined ? {} : { automationId: objectId(automationId) }),
      },
    }
  }
  if (unchecked.kind === 'decideWorkflowRun') {
    const decision: unknown = unchecked.decision
    const version: unknown = unchecked.version

    if (!isRunDecision(decision)) fail('Invalid decision')
    if (version !== undefined && !(Number.isSafeInteger(version) && (version as number) >= 0))
      fail('Invalid version')

    return {
      method: 'POST',
      path: `${runPath(base, unchecked.runId)}/decide`,
      body: { decision, ...(version === undefined ? {} : { version }) },
    }
  }
  if (unchecked.kind === 'recoverWorkflowRun' || unchecked.kind === 'previewWorkflowHandoff') {
    const preview = unchecked.kind === 'previewWorkflowHandoff'
    const choice: unknown = preview ? 'handoff' : unchecked.choice
    const version: unknown = unchecked.version
    const guidance: unknown = unchecked.guidance
    const sessionId: unknown = unchecked.sessionId
    const checked: unknown = 'checked' in unchecked ? unchecked.checked : undefined

    if (!isRecoverChoice(choice)) fail('Invalid choice')
    if (!(Number.isSafeInteger(version) && (version as number) >= 0)) fail('Invalid version')
    if (
      guidance !== undefined &&
      !(
        (choice === 'retry' || choice === 'handoff') &&
        typeof guidance === 'string' &&
        guidance.length <= GUIDANCE_LIMIT
      )
    )
      fail('Invalid guidance')
    if (choice === 'handoff' ? !sessionIdValue(sessionId) : sessionId !== undefined)
      fail('Invalid conversation')
    if (
      checked !== undefined &&
      (preview || checked !== true || !(choice === 'retry' || choice === 'handoff'))
    )
      fail('Invalid repeat confirmation')

    return {
      method: 'POST',
      path: `${runPath(base, unchecked.runId)}/${preview ? 'handoff-preview' : 'recover'}`,
      body: {
        ...(preview ? {} : { choice }),
        version,
        ...(guidance === undefined ? {} : { guidance }),
        ...(sessionId === undefined ? {} : { sessionId }),
        ...(checked === true ? { checked } : {}),
      },
    }
  }
  const action = RUN_ACTION[unchecked.kind]

  if (typeof action !== 'string') throw new Error('Invalid workflow request')

  return {
    method: 'POST',
    path: `${runPath(base, unchecked.runId)}/${action}`,
  }
}

export { isWorkflowsOperation }
