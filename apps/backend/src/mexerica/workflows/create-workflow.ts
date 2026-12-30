import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { AppError } from '@/lib/errors'

import { checkConfirmationSources, workflowHasConfirmation } from './confirmation/source'
import { validateWorkflowInput } from './definition-input'
import { MAX_SESSION } from './policy'
import { repairsAutomation } from './repair/start'
import { ownInProject } from './step-bot'
import { workflows } from './store'

import type { WorkflowDefinition } from './policy'

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

export async function createWorkflow(
  teamId: string,
  projectId: string,
  createdBy: string,
  input: unknown,
  now = new Date(),
): Promise<WorkflowDefinition> {
  const sessionId =
    isRecord(input) && typeof input.sessionId === 'string' ? input.sessionId.trim() : ''
  const candidate = isRecord(input) ? { ...input, createdBy } : input
  const parsed = validateWorkflowInput(candidate)

  if (!parsed.ok) throw new AppError(400, parsed.error, `Invalid workflow: ${parsed.error}`)
  if (workflowHasConfirmation(parsed.value) && !config.mexericaWorkflowConfirmations)
    throw new AppError(409, 'confirmations_off', 'Workflow confirmations are switched off')
  if (repairsAutomation(parsed.value) && !config.mexericaWorkflowRepairs)
    throw new AppError(409, 'repair_off', 'Repairs are switched off on this server')
  if (
    !config.mexericaWorkflowReviewReturn &&
    parsed.value.stages.some((stage) => stage.kind === 'human_approval' && stage.onReturn)
  )
    throw new AppError(409, 'review_return_off', 'Guided returns are switched off on this server')
  if (!sessionId || sessionId.length > MAX_SESSION)
    throw new AppError(400, 'invalid_session', 'The session must be a conversation of this project')
  if (!(await ownInProject(projectId, { teamId, userId: createdBy, sessionId })))
    throw new AppError(400, 'invalid_session', 'The session must be a conversation of this project')
  await checkConfirmationSources(parsed.value.stages, teamId, createdBy, now)
  const definition: WorkflowDefinition = {
    _id: new ObjectId(),
    teamId,
    projectId,
    sessionId,
    name: parsed.value.name,
    createdBy,
    stages: parsed.value.stages,
    maxConcurrentRuns: parsed.value.maxConcurrentRuns,
    maxAttemptsPerStage: parsed.value.maxAttemptsPerStage,
    ...(parsed.value.maxTokensPerRun === undefined
      ? {}
      : { maxTokensPerRun: parsed.value.maxTokensPerRun }),
    enabled: parsed.value.enabled,
    revision: 1,
    createdAt: now,
    updatedAt: now,
  }

  await workflows().insertOne(definition)

  return definition
}
