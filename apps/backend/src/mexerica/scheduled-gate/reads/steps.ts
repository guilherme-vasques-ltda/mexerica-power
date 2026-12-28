// Mexerica (MEP-1574, slice 7): the closed list of reads a gate may make, and how each one is
// compared with what the previous check saw. Each step reads through a function the product already
// has, with its own access check; nothing here runs text written by a person or a Bot.
import { ReadsFailure } from './failure'
import { stepKey } from './state'

import type {
  PeopleDateStep,
  ReadsGateStateRecord,
  ReadsGate,
  ReadsStep,
  ReadsStepState,
  TaskStatus,
} from './types'

/** The product reads a step may make, all inside the owner's own team and account. */
export type ReadsPort = {
  peopleDate?: (
    owner: ReadsOwner,
    step: PeopleDateStep,
    month: number,
    day: number,
  ) => Promise<boolean | null>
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

export type ReadsOwner = { userId: string; teamId: string; timeZone?: string }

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
  if (step.op === 'people_date') {
    const date = new Intl.DateTimeFormat('en-CA', {
      timeZone: owner.timeZone ?? 'UTC',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).formatToParts(now)
    const part = (field: string) => date.find((p) => p.type === field)!.value
    const today = [part('year'), part('month'), part('day')].join('-')
    const found = await port.peopleDate?.(owner, step, Number(part('month')), Number(part('day')))

    if (found == null) throw new ReadsFailure('area_disabled')

    // Remember the local day only. Preserve a previous match if another condition still has to pass.
    return {
      matched: found && prev?.value !== today,
      baseline: false,
      next: found ? { value: today } : (prev ?? {}),
    }
  }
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
  const baseline = outcomes.some((outcome) => outcome.baseline)
  const matched =
    gate.combine === 'all'
      ? outcomes.every((outcome) => outcome.matched)
      : outcomes.some((outcome) => outcome.matched)

  if (baseline || !matched)
    for (const [index, step] of gate.steps.entries()) {
      if (step.op === 'people_date') next[stepKey(index)] = prev?.[stepKey(index)] ?? {}
    }
  if (baseline) return { outcome: 'baseline', next, outcomes }

  return { outcome: matched ? 'match' : 'no_match', next, outcomes }
}

/**
 * The one sentence that rides with a waking message. It is fixed on purpose: no count, status, id or
 * category, because the message lands in a conversation other people may be able to read.
 */
export const WAKE_NOTE = 'Checked before waking: the condition set for this automation was met.'
