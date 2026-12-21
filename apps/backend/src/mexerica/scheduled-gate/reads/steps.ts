// Mexerica (MEP-1574, slice 7): the closed list of reads a gate may make, and how each one is
// compared with what the previous check saw. Each step reads through a function the product already
// has, with its own access check; nothing here runs text written by a person or a Bot.
import { ReadsFailure } from './failure'
import { stepKey } from './state'

import type {
  ReadsGateStateRecord,
  ReadsGate,
  ReadsStep,
  ReadsStepState,
  TaskStatus,
} from './types'

/** The product reads a step may make, all inside the owner's own team and account. */
export type ReadsPort = {
  /** Messages people wrote since `since`, up to `until`; null when the owner cannot read the chat. */
  conversationNewMessages: (
    owner: ReadsOwner,
    sessionId: string,
    since: Date,
    until: Date,
  ) => Promise<number | null>
  /** Notes edited after `since`, or null when the owner's Notes are off. */
  notesChanged: (owner: ReadsOwner, since: Date, category?: string) => Promise<number | null>
  /** The task's status, or null when the owner's Tasks are off. */
  taskStatus: (owner: ReadsOwner, taskId: string) => Promise<TaskStatus | null>
}

export type ReadsOwner = { userId: string; teamId: string }

export type StepOutcome = {
  matched: boolean
  /** True when there was nothing to compare with yet, so this check only records where it stands. */
  baseline: boolean
  next: ReadsStepState
  /** A count or a status, never text from the data. */
  count?: number
  status?: TaskStatus
}

const validDate = (value: string | undefined): Date | null => {
  if (!value) return null
  const at = new Date(value)

  return Number.isFinite(at.getTime()) ? at : null
}

async function evaluateStep(
  step: ReadsStep,
  prev: ReadsStepState | undefined,
  owner: ReadsOwner,
  port: ReadsPort,
  now: Date,
): Promise<StepOutcome> {
  if (step.op === 'task_status') {
    const status = await port.taskStatus(owner, step.taskId)

    if (status === null) throw new ReadsFailure('area_disabled')
    const next = { value: status }

    if (prev?.value === undefined) return { matched: false, baseline: true, next, status }

    return {
      matched: prev.value !== status && (step.to === undefined || step.to === status),
      baseline: false,
      next,
      status,
    }
  }
  const since = validDate(prev?.cursor)
  const next = { cursor: now.toISOString() }
  // The first check reads too, only to prove the owner may read the target before it is trusted.
  const from = since ?? now
  const count =
    step.op === 'conversation_new_messages'
      ? await port.conversationNewMessages(owner, step.sessionId, from, now)
      : await port.notesChanged(owner, from, step.category)

  if (count === null)
    throw new ReadsFailure(step.op === 'notes_changed' ? 'area_disabled' : 'target_not_accessible')

  if (!since) return { matched: false, baseline: true, next }

  return { matched: count > (step.greaterThan ?? 0), baseline: false, next, count }
}

export type StepsEvaluation = {
  outcome: 'baseline' | 'match' | 'no_match'
  next: ReadsGateStateRecord
  outcomes: StepOutcome[]
}

/** Reads every step once and decides: any step (default) or every step must match. */
export async function evaluateSteps(
  gate: Pick<ReadsGate, 'steps' | 'combine'>,
  prev: ReadsGateStateRecord | undefined,
  owner: ReadsOwner,
  port: ReadsPort,
  now: Date,
): Promise<StepsEvaluation> {
  const outcomes: StepOutcome[] = []

  for (const [index, step] of gate.steps.entries())
    outcomes.push(await evaluateStep(step, prev?.[stepKey(index)], owner, port, now))
  const next: ReadsGateStateRecord = {}

  for (const [index, outcome] of outcomes.entries()) next[stepKey(index)] = outcome.next
  if (outcomes.some((outcome) => outcome.baseline)) return { outcome: 'baseline', next, outcomes }
  const matched =
    gate.combine === 'all'
      ? outcomes.every((outcome) => outcome.matched)
      : outcomes.some((outcome) => outcome.matched)

  return { outcome: matched ? 'match' : 'no_match', next, outcomes }
}

const plural = (count: number, one: string, many: string) =>
  `${String(count)} ${count === 1 ? one : many}`

/** The sentence that rides with a waking message: only counts and statuses, never the data's text. */
export function wakeNoteFor(gate: Pick<ReadsGate, 'steps'>, outcomes: StepOutcome[]): string {
  const parts = gate.steps.flatMap((step, index) => {
    const outcome = outcomes[index]

    if (!outcome?.matched) return []
    if (step.op === 'conversation_new_messages')
      return [`${plural(outcome.count ?? 0, 'new message', 'new messages')} in the watched chat`]
    if (step.op === 'notes_changed')
      return [`${plural(outcome.count ?? 0, 'note', 'notes')} added or edited`]

    return [`a watched task is now ${outcome.status ?? 'changed'}`]
  })

  return `Checked before waking: ${parts.join('; ')}.`
}
