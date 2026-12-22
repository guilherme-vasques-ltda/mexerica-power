// Workflows (MEP-1389): definitions, stages and validation. Pure: no clock, no storage.
import { parseScheduledGate } from '@/mexerica/scheduled-gate'

import { REPAIR_ACTIONS } from './repair/types'

import type { RepairActionCode, RepairDecision } from './repair/types'
import type { ScheduledGate } from '@/mexerica/scheduled-gate'
import type { ObjectId } from 'mongodb'

const MINUTE = 60_000
const HOUR = 60 * MINUTE
const DAY = 24 * HOUR

export const MAX_STAGES = 12
export const MAX_NAME = 80
export const MAX_TITLE = 80
export const MAX_INSTRUCTIONS = 2000
export const MAX_PROMPT = 500
export const MAX_MESSAGE = 500
export const MAX_INPUT = 4000
export const MAX_OUTPUT = 4000
export const MAX_SESSION = 128
export const MAX_HISTORY = 50
export const MAX_COMPLETED_EFFECTS = 100
export const MAX_CONCURRENT_RUNS = 10
export const MAX_ATTEMPTS_PER_STAGE = 10
export const MAX_TOKENS_PER_RUN = 1_000_000_000
export const DEFAULT_CONCURRENT_RUNS = 2
export const DEFAULT_ATTEMPTS_PER_STAGE = 3
export const MAX_RUNNING_PER_TEAM = 10
export const MAX_OPEN_RUNS_PER_WORKFLOW = 20
export const MAX_TIMEOUT_MINUTES = 1440
export const MAX_APPROVAL_TIMEOUT_MINUTES = 30 * 24 * 60
export const ENDED_RETENTION_MS = 30 * DAY
export const GATE_POLL_MS = 5 * MINUTE

export const STAGE_KEY = /^[a-z0-9][a-z0-9_-]{0,31}$/u

/** A new kind needs an entry here, its default timeout, its fields in `parseStage` and its runner. */
export const STAGE_KINDS = [
  'agent_step',
  'gate_check',
  'human_approval',
  'notify',
  'repair_action',
] as const
export type StageKind = (typeof STAGE_KINDS)[number]

export const DEFAULT_TIMEOUT_MINUTES: Record<StageKind, number> = {
  agent_step: 60,
  gate_check: 5,
  human_approval: 1440,
  notify: 5,
  repair_action: 5,
}

export type StageOutcome = 'advance' | 'retry' | 'block' | 'fail' | 'wait'
export type Decision = 'approve' | 'reject' | 'cancel'
export type RunStatus =
  'queued' | 'running' | 'waiting_approval' | 'paused' | 'completed' | 'failed' | 'cancelled'

export const OPEN_RUN_STATUSES: readonly RunStatus[] = [
  'queued',
  'running',
  'waiting_approval',
  'paused',
]
/** Only `running` counts toward concurrency; waiting_approval, queued and paused cost no slot. */
export const ACTIVE_RUN_STATUSES: readonly RunStatus[] = ['running']
export const TERMINAL_RUN_STATUSES: readonly RunStatus[] = ['completed', 'failed', 'cancelled']

type StageBase = {
  key: string
  title: string
  timeoutMinutes: number
}

export type AgentStepStage = StageBase & { kind: 'agent_step'; instructions: string }
export type GateCheckStage = StageBase & { kind: 'gate_check'; gate: ScheduledGate }
export type HumanApprovalStage = StageBase & {
  kind: 'human_approval'
  prompt: string
  onReject?: string
}
export type NotifyStage = StageBase & { kind: 'notify'; message: string }
/** Only a code of the server's closed list: it carries no command, target or text of a Bot. */
export type RepairActionStage = StageBase & { kind: 'repair_action'; action: RepairActionCode }
export type StageDef =
  AgentStepStage | GateCheckStage | HumanApprovalStage | NotifyStage | RepairActionStage

export type WorkflowDefinition = {
  _id: ObjectId
  teamId: string
  projectId: string
  sessionId: string
  name: string
  createdBy: string
  stages: StageDef[]
  maxConcurrentRuns: number
  maxAttemptsPerStage: number
  maxTokensPerRun?: number
  enabled: boolean
  revision: number
  createdAt: Date
  updatedAt: Date
}

export type WorkflowInput = {
  name: string
  stages: StageDef[]
  maxConcurrentRuns: number
  maxAttemptsPerStage: number
  maxTokensPerRun?: number
  enabled: boolean
}

export type RunHistoryEntry = {
  at: Date
  from: RunStatus
  to: RunStatus
  stageKey?: string
  outcome?: StageOutcome
  decision?: Decision | RepairDecision
  by?: string
}

/** The agent step a cancel met: until `settled` its Bot may still finish, or stay silent past `until`. */
export type CancelledStage = {
  effectKey: string
  until: Date
  settled?: 'not_started' | 'finished'
}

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
    if (raw.onReject !== undefined && typeof raw.onReject !== 'string')
      return { ok: false, error: 'invalid_stage' }
    const stage: StageDef =
      raw.onReject === undefined
        ? { ...base, kind, prompt }
        : { ...base, kind, prompt, onReject: raw.onReject }

    return { ok: true, stage }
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

export { MAX_STAGE_PROMPT, stagePrompt } from './stage-prompt'
export type { StagePromptInput } from './stage-prompt'
