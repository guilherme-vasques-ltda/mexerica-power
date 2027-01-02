import {
  CONFIRMATION_INSTRUCTION_LIMIT,
  isConfirmationReference,
  isWorkflowId,
  isWorkflowRepairAction,
  isWorkflowStageKind,
  WORKFLOW_LIMITS,
} from './model.ts'

import type { WorkflowDraft, WorkflowStage } from './model.ts'

const STAGE_KEY = /^[a-z0-9][a-z0-9_-]{0,31}$/u

export const fail = (message: string): never => {
  throw new Error(message)
}

const objectRecord = (value: unknown): Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : fail('Invalid workflow')

const boundedText = (value: unknown, max: number, field: string): string => {
  const text = typeof value === 'string' ? value.trim() : ''

  return text && text.length <= max ? text : fail(`Invalid ${field}`)
}

export const boundedInput = (value: unknown): string =>
  typeof value === 'string' && value.length <= WORKFLOW_LIMITS.input ? value : fail('Invalid input')

const integer = (value: unknown, min: number, max: number, field: string): number =>
  Number.isSafeInteger(value) && (value as number) >= min && (value as number) <= max
    ? (value as number)
    : fail(`Invalid ${field}`)

function stageValue(value: unknown): WorkflowStage {
  const stage = objectRecord(value)
  const key =
    typeof stage.key === 'string' && STAGE_KEY.test(stage.key) ? stage.key : fail('Invalid stage')
  const title = boundedText(stage.title, WORKFLOW_LIMITS.stageTitle, 'stage')
  const kind = isWorkflowStageKind(stage.kind) ? stage.kind : fail('Invalid stage')
  const limit =
    kind === 'human_approval'
      ? WORKFLOW_LIMITS.approvalTimeoutMinutes
      : WORKFLOW_LIMITS.timeoutMinutes
  const timeoutMinutes = integer(stage.timeoutMinutes, 1, limit, 'stage')
  const base = { key, title, kind, timeoutMinutes }

  if (kind === 'agent_step')
    return {
      ...base,
      kind,
      instructions: boundedText(stage.instructions, WORKFLOW_LIMITS.instructions, 'instructions'),
    }
  if (kind === 'notify')
    return {
      ...base,
      kind,
      message: boundedText(stage.message, WORKFLOW_LIMITS.message, 'message'),
    }
  if (kind === 'repair_action')
    return isWorkflowRepairAction(stage.action)
      ? { ...base, kind, action: stage.action }
      : fail('Invalid stage')
  if (kind === 'human_approval') {
    const prompt = boundedText(stage.prompt, WORKFLOW_LIMITS.prompt, 'prompt')

    if (stage.onReject === undefined) return { ...base, kind, prompt }
    const onReject = stage.onReject

    if (typeof onReject !== 'string' || !STAGE_KEY.test(onReject)) return fail('Invalid stage')

    return { ...base, kind, prompt, onReject }
  }

  if (kind === 'confirmation_wait') {
    if (!isWorkflowId(stage.triggerId) || !isConfirmationReference(stage.event))
      return fail('Invalid confirmation wait')
    const wait = { ...base, kind, triggerId: stage.triggerId, event: stage.event }

    return stage.instruction === undefined
      ? wait
      : {
          ...wait,
          instruction: boundedText(
            stage.instruction,
            CONFIRMATION_INSTRUCTION_LIMIT,
            'instruction',
          ),
        }
  }

  return { ...base, kind, gate: objectRecord(stage.gate) }
}

function draftValue(value: unknown): WorkflowDraft {
  const draft = objectRecord(value)
  const stages = Array.isArray(draft.stages) ? draft.stages.map(stageValue) : fail('Invalid stages')

  if (stages.length < 1 || stages.length > WORKFLOW_LIMITS.maxStages) fail('Invalid stages')
  const built: WorkflowDraft = {
    name: boundedText(draft.name, WORKFLOW_LIMITS.name, 'name'),
    sessionId: boundedText(draft.sessionId, WORKFLOW_LIMITS.sessionId, 'session'),
    stages,
  }

  if (draft.maxConcurrentRuns !== undefined)
    built.maxConcurrentRuns = integer(
      draft.maxConcurrentRuns,
      1,
      WORKFLOW_LIMITS.maxConcurrentRuns,
      'maxConcurrentRuns',
    )
  if (draft.maxAttemptsPerStage !== undefined)
    built.maxAttemptsPerStage = integer(
      draft.maxAttemptsPerStage,
      1,
      WORKFLOW_LIMITS.maxAttemptsPerStage,
      'maxAttemptsPerStage',
    )
  if (draft.maxTokensPerRun !== undefined)
    built.maxTokensPerRun = integer(
      draft.maxTokensPerRun,
      1,
      WORKFLOW_LIMITS.maxTokensPerRun,
      'maxTokensPerRun',
    )
  if (draft.enabled !== undefined) {
    if (typeof draft.enabled !== 'boolean') return fail('Invalid enabled')
    built.enabled = draft.enabled
  }

  return built
}

export { draftValue }
