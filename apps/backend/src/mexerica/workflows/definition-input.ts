// Workflows (MEP-1389): what a person may save as a workflow. Pure: no clock, no storage.
import { parseScheduledGate } from '@/mexerica/scheduled-gate'

import { confirmationReference, confirmationSourceId } from './confirmation/model'
import {
  DEFAULT_ATTEMPTS_PER_STAGE,
  DEFAULT_CONCURRENT_RUNS,
  DEFAULT_TIMEOUT_MINUTES,
  MAX_APPROVAL_TIMEOUT_MINUTES,
  MAX_ATTEMPTS_PER_STAGE,
  MAX_CONCURRENT_RUNS,
  MAX_INSTRUCTIONS,
  MAX_MESSAGE,
  MAX_NAME,
  MAX_PROMPT,
  MAX_STAGES,
  MAX_TIMEOUT_MINUTES,
  MAX_TITLE,
  MAX_TOKENS_PER_RUN,
  STAGE_KEY,
  STAGE_KINDS,
} from './policy'
import { REPAIR_ACTIONS } from './repair/types'
import { reviewReturnTarget } from './review-return'

import type { StageDef, StageKind, WorkflowInput } from './policy'
import type { ScheduledGate } from '@/mexerica/scheduled-gate'

export type ValidationResult = { ok: true; value: WorkflowInput } | { ok: false; error: string }

type Record_ = Record<string, unknown>
const isRecord = (value: unknown): value is Record_ =>
  typeof value === 'object' && value !== null && !Array.isArray(value)
const fail = (error: string): ValidationResult => ({ ok: false, error })

function parseText(raw: unknown, max: number): string | null {
  if (typeof raw !== 'string') return null
  const text = raw.trim()

  return text.length > 0 && text.length <= max ? text : null
}

function parseTimeout(raw: unknown, kind: StageKind): number | null {
  const limit = kind === 'human_approval' ? MAX_APPROVAL_TIMEOUT_MINUTES : MAX_TIMEOUT_MINUTES
  const value = raw === undefined ? DEFAULT_TIMEOUT_MINUTES[kind] : raw

  if (typeof value !== 'number' || !Number.isInteger(value) || value < 1 || value > limit)
    return null

  return value
}

type GateResult = { ok: true; gate: ScheduledGate } | { ok: false; error: string }

function parseGate(raw: unknown, ownerUserId: string): GateResult {
  if (isRecord(raw) && raw.kind === 'exec') return { ok: false, error: 'gate_exec_not_allowed' }

  try {
    return {
      ok: true,
      gate: parseScheduledGate(raw, { userId: ownerUserId }, ownerUserId),
    }
  } catch (error) {
    const code =
      isRecord(error) && typeof error.code === 'string' ? error.code : 'invalid_scheduled_gate'

    return { ok: false, error: code }
  }
}

type StageResult = { ok: true; stage: StageDef } | { ok: false; error: string }

function parseStage(raw: unknown, ownerUserId: string): StageResult {
  if (!isRecord(raw)) return { ok: false, error: 'invalid_stage' }
  const key = typeof raw.key === 'string' ? raw.key : ''
  const title = parseText(raw.title, MAX_TITLE)
  const kind = STAGE_KINDS.find((value) => value === raw.kind)

  if (!STAGE_KEY.test(key) || title === null || kind === undefined)
    return { ok: false, error: 'invalid_stage' }
  const timeoutMinutes = parseTimeout(raw.timeoutMinutes, kind)

  if (timeoutMinutes === null) return { ok: false, error: 'invalid_stage' }
  const base = { key, title, timeoutMinutes, kind }

  if (kind === 'agent_step') {
    const instructions = parseText(raw.instructions, MAX_INSTRUCTIONS)

    return instructions === null
      ? { ok: false, error: 'invalid_stage' }
      : { ok: true, stage: { ...base, kind, instructions } }
  }
  if (kind === 'gate_check') {
    const parsed = parseGate(raw.gate, ownerUserId)

    return parsed.ok ? { ok: true, stage: { ...base, kind, gate: parsed.gate } } : parsed
  }
  if (kind === 'human_approval') {
    const prompt = parseText(raw.prompt, MAX_PROMPT)

    if (prompt === null) return { ok: false, error: 'invalid_stage' }
    const { onReject, onReturn } = raw

    if (
      (onReject !== undefined && typeof onReject !== 'string') ||
      (onReturn !== undefined && typeof onReturn !== 'string')
    )
      return { ok: false, error: 'invalid_stage' }

    return {
      ok: true,
      stage: {
        ...base,
        kind,
        prompt,
        ...(onReject === undefined ? {} : { onReject }),
        ...(onReturn === undefined ? {} : { onReturn }),
      },
    }
  }
  if (kind === 'confirmation_wait') {
    const triggerId = confirmationSourceId.safeParse(raw.triggerId)
    const event = confirmationReference.safeParse(raw.event)

    return triggerId.success && event.success
      ? { ok: true, stage: { ...base, kind, triggerId: triggerId.data, event: event.data } }
      : { ok: false, error: 'invalid_confirmation_source' }
  }
  if (kind === 'repair_action') {
    const action = REPAIR_ACTIONS.find((code) => code === raw.action)

    return action === undefined
      ? { ok: false, error: 'invalid_stage' }
      : { ok: true, stage: { ...base, kind, action } }
  }
  const message = parseText(raw.message, MAX_MESSAGE)

  return message === null
    ? { ok: false, error: 'invalid_stage' }
    : { ok: true, stage: { ...base, kind: 'notify', message } }
}

type StagesResult = { ok: true; stages: StageDef[] } | { ok: false; error: string }

function parseStages(raw: unknown, owner: string): StagesResult {
  if (!Array.isArray(raw) || raw.length < 1) return { ok: false, error: 'no_stages' }
  if (raw.length > MAX_STAGES) return { ok: false, error: 'too_many_stages' }
  const stages: StageDef[] = []
  const seen = new Set<string>()

  for (const item of raw) {
    const parsed = parseStage(item, owner)

    if (!parsed.ok) return parsed
    const stage = parsed.stage

    if (seen.has(stage.key)) return { ok: false, error: 'duplicate_stage_key' }
    if (stage.kind === 'human_approval' && stage.onReject !== undefined) {
      const target = stages.findIndex((candidate) => candidate.key === stage.onReject)

      if (target === -1) return { ok: false, error: 'invalid_on_reject' }
      // A repair is never run over again: its record says what is in place and what can be undone.
      if (stages.slice(target).some((row) => row.kind === 'repair_action'))
        return { ok: false, error: 'invalid_on_reject' }
    }
    seen.add(stage.key)
    stages.push(stage)
  }

  return { ok: true, stages }
}

function parseLimit(raw: unknown, fallback: number, max: number): number | null {
  const value = raw === undefined ? fallback : raw

  if (typeof value !== 'number' || !Number.isInteger(value) || value < 1 || value > max) return null

  return value
}

export function validateWorkflowInput(input: unknown): ValidationResult {
  if (!isRecord(input)) return fail('invalid_input')
  const owner = typeof input.createdBy === 'string' ? input.createdBy : 'workflow'
  const name = parseText(input.name, MAX_NAME)

  if (name === null) return fail('invalid_name')
  const parsedStages = parseStages(input.stages, owner)

  if (!parsedStages.ok) return fail(parsedStages.error)
  const stages = parsedStages.stages

  if (
    stages.some(
      (stage, index) =>
        stage.kind === 'human_approval' &&
        stage.onReturn !== undefined &&
        !reviewReturnTarget(stages, index),
    )
  )
    return fail('invalid_on_return')
  const maxConcurrentRuns = parseLimit(
    input.maxConcurrentRuns,
    DEFAULT_CONCURRENT_RUNS,
    MAX_CONCURRENT_RUNS,
  )

  if (maxConcurrentRuns === null) return fail('invalid_max_concurrent_runs')
  const maxAttemptsPerStage = parseLimit(
    input.maxAttemptsPerStage,
    DEFAULT_ATTEMPTS_PER_STAGE,
    MAX_ATTEMPTS_PER_STAGE,
  )

  if (maxAttemptsPerStage === null) return fail('invalid_max_attempts_per_stage')
  const maxTokensPerRun =
    input.maxTokensPerRun === undefined
      ? undefined
      : parseLimit(input.maxTokensPerRun, 0, MAX_TOKENS_PER_RUN)

  if (maxTokensPerRun === null) return fail('invalid_max_tokens_per_run')
  if (input.enabled !== undefined && typeof input.enabled !== 'boolean')
    return fail('invalid_enabled')
  const enabled = input.enabled === undefined ? true : input.enabled

  return {
    ok: true,
    value: {
      name,
      stages,
      maxConcurrentRuns,
      maxAttemptsPerStage,
      ...(maxTokensPerRun === undefined ? {} : { maxTokensPerRun }),
      enabled,
    },
  }
}
