import type {
  AgentTrigger,
  AgentTriggerReadsGateInput,
  AgentTriggerReadsRevokeInput,
  AgentTriggerReadsStep,
} from '../../api/agent-trigger-types.ts'

/** Whether the server announces checks by reads (`gateReads: 1` in the home's capabilities). */
export const announcesGateReads = (value: unknown) =>
  (value as { gateReads?: unknown } | null | undefined)?.gateReads === 1

export const MAX_READ_STEPS = 4
export const READ_OPS = [
  'conversation_new_messages',
  'notes_changed',
  'task_status',
  'people_date',
] as const
export const TASK_STATUSES = ['open', 'completed', 'archived', 'missing'] as const

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/iu

export type ReadsStepDraft = {
  op: (typeof READ_OPS)[number]
  /** The conversation or the task, by its id. */
  target: string
  category: string
  greaterThan: string
  to: '' | (typeof TASK_STATUSES)[number]
}

export type ReadsGateDraft = {
  steps: ReadsStepDraft[]
  combine: 'any' | 'all'
  consent: boolean
}

export const emptyStep = (op: ReadsStepDraft['op'] = 'notes_changed'): ReadsStepDraft => ({
  op,
  target: '',
  category: '',
  greaterThan: '0',
  to: '',
})

const textOf = (value: unknown) => (typeof value === 'string' ? value : '')

const asStep = (value: unknown): ReadsStepDraft | null => {
  const step = value as Record<string, unknown> | null

  if (!step || typeof step !== 'object') return null
  const op = READ_OPS.find((known) => known === step.op)

  if (!op) return null
  const to = TASK_STATUSES.find((known) => known === step.to)

  return {
    op,
    target: textOf(
      op === 'people_date' ? step.personId : op === 'task_status' ? step.taskId : step.sessionId,
    ),
    category:
      op === 'people_date'
        ? textOf(step.label)
        : typeof step.category === 'string'
          ? step.category
          : '',
    greaterThan: String(typeof step.greaterThan === 'number' ? step.greaterThan : 0),
    to: to ?? '',
  }
}

/** The saved check as a draft: `null` when there is none, or when it is another kind of check. */
export function readsGateDraft(trigger: AgentTrigger): ReadsGateDraft | null {
  const gate = trigger.scheduledGate

  if (gate?.kind !== 'reads' || !Array.isArray(gate.steps)) return null
  const steps = (gate.steps as unknown[]).map(asStep)

  if (steps.some((step) => step === null) || !steps.length) return null

  return {
    steps: steps as ReadsStepDraft[],
    combine: gate.combine === 'all' ? 'all' : 'any',
    consent:
      Boolean(gate.ownerConsent) && !(gate.ownerConsent as { revokedAt?: unknown }).revokedAt,
  }
}

/** A check of another kind is kept as it is; the editor neither shows nor changes it. */
export const hasOtherGate = (trigger: AgentTrigger) =>
  Boolean(trigger.scheduledGate) && trigger.scheduledGate?.kind !== 'reads'

export type GateProblem = 'steps' | 'consent'

function toStep(step: ReadsStepDraft): AgentTriggerReadsStep | null {
  const greaterThan = Number(step.greaterThan)

  if (!Number.isInteger(greaterThan) || greaterThan < 0 || greaterThan > 200) return null
  const target = step.target.trim()
  const category = step.category.trim()

  if (step.op === 'people_date')
    return category && category.length <= 80 && (!target || UUID.test(target))
      ? { op: step.op, label: category, ...(target ? { personId: target } : {}) }
      : null
  if (step.op === 'conversation_new_messages')
    return target && target.length <= 128
      ? { op: step.op, sessionId: target, ...(greaterThan ? { greaterThan } : {}) }
      : null
  if (step.op === 'task_status')
    return UUID.test(target)
      ? { op: step.op, taskId: target, ...(step.to ? { to: step.to } : {}) }
      : null
  if (category.length > 40) return null

  return { op: step.op, ...(category ? { category } : {}), ...(greaterThan ? { greaterThan } : {}) }
}

/** What goes to the server for a check draft, or what is wrong with it. */
export function readsGateInput(
  draft: ReadsGateDraft,
  options: { needsConsent: boolean },
):
  | { gate: Omit<AgentTriggerReadsGateInput, 'ownerConsent'>; problem?: never }
  | { gate?: never; problem: GateProblem } {
  if (!draft.steps.length || draft.steps.length > MAX_READ_STEPS) return { problem: 'steps' }
  const steps = draft.steps.map(toStep)

  if (steps.some((step) => step === null)) return { problem: 'steps' }
  if (options.needsConsent && !draft.consent) return { problem: 'consent' }

  return {
    gate: {
      kind: 'reads',
      steps: steps as AgentTriggerReadsStep[],
      ...(draft.combine === 'all' && steps.length > 1 ? { combine: 'all' as const } : {}),
    },
  }
}

const stepKey = (step: ReadsStepDraft) =>
  step.op === 'people_date'
    ? [step.op, step.category.trim(), step.target]
    : step.op === 'notes_changed'
      ? [step.op, step.category.trim(), step.greaterThan]
      : step.op === 'task_status'
        ? [step.op, step.target.trim(), step.to]
        : [step.op, step.target.trim(), step.greaterThan]

/** True when the draft differs from the saved check in anything the server keeps. */
export const readsGateChanged = (before: ReadsGateDraft | null, after: ReadsGateDraft | null) =>
  JSON.stringify(before && { ...before, steps: before.steps.map(stepKey) }) !==
  JSON.stringify(after && { ...after, steps: after.steps.map(stepKey) })

/**
 * The part of the save that concerns the check: nothing when it did not change, `null` to take it
 * away, the permission taken back when it was ticked and no longer is (the check stays and stops),
 * or the new check with the person's consent, which must be ticked for any saved check.
 */
export function readsGatePatch(
  before: ReadsGateDraft | null,
  after: ReadsGateDraft | null,
):
  | { patch?: undefined; problem?: never }
  | {
      patch: { scheduledGate: AgentTriggerReadsGateInput | AgentTriggerReadsRevokeInput | null }
      problem?: never
    }
  | { patch?: never; problem: GateProblem } {
  if (!readsGateChanged(before, after)) return {}
  if (!after) return { patch: { scheduledGate: null } }
  if (
    !after.consent &&
    after.steps.some((step) => step.op === 'people_date') &&
    (!before || readsGateChanged({ ...before, consent: false }, after))
  )
    return { problem: 'consent' }
  if (before?.consent && !after.consent)
    return { patch: { scheduledGate: { kind: 'reads', ownerConsent: false } } }
  const input = readsGateInput(after, { needsConsent: true })

  if (input.problem) return { problem: input.problem }

  return { patch: { scheduledGate: { ...input.gate, ownerConsent: true } } }
}

export type GateStatus = {
  hasGate: boolean
  lastResult: { at: string; decision: 'pass' | 'skip'; reason: string; errored: boolean } | null
  pausedAt: string | null
}

export function parseGateStatus(value: unknown): GateStatus | null {
  const row = value as Record<string, unknown> | null

  if (!row || typeof row !== 'object' || typeof row.hasGate !== 'boolean') return null
  const last = row.lastResult as Record<string, unknown> | null
  const lastResult: GateStatus['lastResult'] =
    last &&
    typeof last === 'object' &&
    typeof last.at === 'string' &&
    (last.decision === 'pass' || last.decision === 'skip') &&
    typeof last.reason === 'string'
      ? {
          at: last.at,
          decision: last.decision === 'pass' ? 'pass' : 'skip',
          reason: last.reason,
          errored: last.errored === true,
        }
      : null

  return {
    hasGate: row.hasGate,
    lastResult,
    pausedAt: typeof row.pausedAt === 'string' ? row.pausedAt : null,
  }
}

export type GateTestResult = { wouldWake: boolean; reason: string }

export function parseGateTest(value: unknown): GateTestResult | null {
  const row = value as Record<string, unknown> | null

  if (!row || typeof row !== 'object' || typeof row.wouldWake !== 'boolean') return null

  return { wouldWake: row.wouldWake, reason: typeof row.reason === 'string' ? row.reason : '' }
}
