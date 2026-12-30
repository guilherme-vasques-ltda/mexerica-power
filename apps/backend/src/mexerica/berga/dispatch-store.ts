import { config } from '@/config'
import { db } from '@/lib/db'
import { AppError } from '@/lib/errors'

import { LIMITS } from './dispatch-limits'
import { reviewerView } from './reviewer-view'
import { adjustmentCandidate } from './step-adjustment-candidate'
import { untilView } from './until/view'

import type { DeliveryLink } from './delivery-link'
import type { DeadlineRef } from './deadline-reference'
import type { BergaRequestView } from './dispatch-view'
import type { RequestSource } from './request-source'
import type { ReviewerPick } from './reviewer-pick'
import type { BergaOutcomeKind, StoredOutcome } from './step-outcome'
import type { BergaUntil, StoredRepeat } from './until/types'

export { LIMITS }
export type { BergaRequestView } from './dispatch-view'
export type { StoredOutcome } from './step-outcome'

export type BergaScope = { teamId: string; userId: string }

/** One unit of work for one of the person's own Bots. `dependsOn` holds earlier step indexes, from 0. */
export type BergaStep = {
  botId: string
  title: string
  prompt: string
  runtimeId?: string
  model?: string
  effort?: string
  dependsOn?: number[]
  delivery?: DeliveryLink
  projectDeadline?: DeadlineRef
  /** Repeats the step until this is met or a limit is reached (MEP-1577). */
  until?: BergaUntil
}

export type BergaStepStatus =
  | 'pending'
  | 'starting'
  | 'running'
  | 'waiting'
  | 'ready'
  | 'done'
  | 'blocked'
  | 'failed'
  | 'stopped'
  | 'skipped'
export type BergaReasonCode = 'stalled_after_retry' | 'run_crashed' | 'missing_outcome'
export const RUN_CRASHED = 'run_crashed'
export const MISSING_OUTCOME = 'missing_outcome'
export type BergaRequestStatus = 'running' | 'done' | 'failed' | 'stopped'
export type BergaRoute = {
  runtimeId?: string
  model?: string
  effort?: string
  reason: string
  receiptId?: string
}

export type StoredHeldReport = Pick<StoredOutcome, 'summary' | 'reportId' | 'at'> & {
  status: BergaStepStatus
  kind?: BergaOutcomeKind
}

export type StoredStep = Required<Pick<BergaStep, 'botId' | 'title' | 'prompt' | 'dependsOn'>> &
  Pick<BergaStep, 'runtimeId' | 'model' | 'effort' | 'until' | 'projectDeadline' | 'delivery'> & {
    deadlineCheckId?: string
    index: number
    /** The native delegation request id: unguessable, so no agent can claim the Task first. */
    key: string
    /** Derived from `key` before anything runs, so the link is durable from the start. */
    sessionId: string
    status: BergaStepStatus
    reason?: string
    /** Why the step failed when the app should say it in the person's language. */
    reasonCode?: BergaReasonCode
    /** When its Task's run ended unexpectedly; cleared when the Task runs again. */
    crashedAt?: Date
    /** When the one automatic retry of a stalled step began. */
    retriedAt?: Date
    route?: BergaRoute
    requiredReviewer?: ReviewerPick
    confirmedReviewer?: string
    /** The exact brief the Task got; a retry must send the same one. Never listed. */
    brief?: string
    prepared?: boolean
    mutedPeriodQuestions?: string[]
    reportId?: string
    summary?: string
    reportedAt?: Date
    /** The structured closing report; once present, later reports are held instead of replacing it. */
    outcome?: StoredOutcome
    /** A different report that arrived after the outcome, kept for the owner to review. */
    heldReport?: StoredHeldReport
    /** Where a step with `until` stands. */
    repeat?: StoredRepeat
    startingAt?: Date
    startedAt?: Date
    finishedAt?: Date
  }

export type BergaRequestDoc = {
  _id: string
  userId: string
  teamId: string
  originSessionId: string
  originChannelId?: string
  requestSource?: RequestSource
  slot?: number
  parkedSlot?: number
  turnKey: string
  stepsHash: string
  locale: string
  title: string
  /** The owner's stop points the asking turn was under; every step's job is under them too. */
  stopPoints?: string[]
  status: BergaRequestStatus
  steps: StoredStep[]
  createdAt: Date
  updatedAt: Date
  deadlineAt: Date
  pausedAt?: Date
  resumedAt?: Date
  pauseRevision?: number
  expiringAt?: Date
  stopRequestedAt?: Date
  delivery?: {
    claimedAt?: Date
    deliveredAt?: Date
    droppedAt?: Date
    via?: 'turn' | 'tool_result'
    error?: string
  }
}

export const bergaRequests = () => db().collection<BergaRequestDoc>('mexerica_berga_requests')

export const activeDispatch = (doc: BergaRequestDoc) => ({
  _id: doc._id,
  status: 'running' as const,
  pausedAt: { $exists: false },
  expiringAt: { $exists: false },
  pauseRevision: doc.pauseRevision ?? { $exists: false },
})

const TERMINAL: ReadonlySet<BergaStepStatus> = new Set([
  'ready',
  'done',
  'blocked',
  'failed',
  'stopped',
  'skipped',
])

export const isTerminal = (status: BergaStepStatus) => TERMINAL.has(status)
export const isCrashed = (step: Pick<StoredStep, 'status'> & { reasonCode?: string }) =>
  step.status === 'failed' && step.reasonCode === RUN_CRASHED

/** A plain "ready" is intentional. Only "done" without evidence awaits another report. */
export const isAwaitingOutcome = (step: Pick<StoredStep, 'status'> & { reasonCode?: string }) =>
  config.mexericaBergaOutcomes && step.status === 'ready' && step.reasonCode === MISSING_OUTCOME

/** A closing state may still wait for a resumed run or valid completion evidence. */
export const isSettled = (step: Pick<StoredStep, 'status'> & { reasonCode?: string }) =>
  isTerminal(step.status) && !isCrashed(step) && !isAwaitingOutcome(step)

/** The steps this step depends on, within the same request. */
export const dependenciesOf = (doc: BergaRequestDoc, step: StoredStep) =>
  (step.dependsOn ?? []).flatMap((index) => doc.steps[index] ?? [])

export const isSatisfied = (step: Pick<StoredStep, 'status' | 'reasonCode'>) =>
  step.status === 'done' || (step.status === 'ready' && !isAwaitingOutcome(step))

/** A step whose Task may be running now, and so may need a stop. */
export const isLive = (step: StoredStep) =>
  step.status === 'starting' || step.status === 'running' || step.status === 'waiting'

export const clip = (text: string, max: number) =>
  text.length > max ? `${text.slice(0, max - 1)}…` : text

export async function setupBergaDispatch(): Promise<void> {
  await bergaRequests().createIndexes([
    { key: { userId: 1, teamId: 1, createdAt: -1 } },
    { key: { 'steps.sessionId': 1 } },
    { key: { status: 1, updatedAt: 1 } },
    {
      key: { teamId: 1, userId: 1, slot: 1 },
      unique: true,
      partialFilterExpression: { status: 'running', slot: { $exists: true } },
    },
    {
      key: { teamId: 1, userId: 1, parkedSlot: 1 },
      unique: true,
      partialFilterExpression: { status: 'running', parkedSlot: { $exists: true } },
    },
  ])
}

// The partial index releases a slot as soon as the request finishes. Counting
// and then inserting could let simultaneous turns exceed the owner's limit.
export async function reserveRequest(doc: BergaRequestDoc) {
  for (let slot = 0; slot < LIMITS.openRequests; slot++) {
    try {
      await bergaRequests().insertOne({ ...doc, slot })

      return null
    } catch (error) {
      if ((error as { code?: number }).code !== 11000) throw error
      const same = await bergaRequests().findOne({ _id: doc._id })

      if (same) return same
    }
  }
  throw new AppError(
    429,
    'berga_requests_limit',
    `You already have ${String(LIMITS.openRequests)} Berga requests running. Wait for one to finish or stop one.`,
  )
}

/** Only live dependencies that actually prevent a pending step from starting. */
function viewDependencies(doc: BergaRequestDoc, step: StoredStep) {
  const unresolved = dependenciesOf(doc, step).filter((dep) => !isSatisfied(dep))

  return unresolved.some(isSettled) ? [] : unresolved.map(({ index }) => index)
}

/** What a person or BERGA may read: no prompt, brief, report summary or delegation key. */
export function requestView(
  doc: BergaRequestDoc,
  audience: 'person' | 'model' = 'person',
): BergaRequestView {
  const model = audience === 'model'
  const open =
    !model &&
    doc.status === 'running' &&
    !doc.pausedAt &&
    !doc.stopRequestedAt &&
    !doc.expiringAt &&
    doc.deadlineAt.getTime() > Date.now()

  return {
    id: doc._id,
    title: doc.title,
    status: doc.status,
    createdAt: doc.createdAt.toISOString(),
    updatedAt: doc.updatedAt.toISOString(),
    originSessionId: doc.originSessionId,
    canStop: doc.status === 'running',
    ...(!model &&
    config.mexericaBergaStepAdjustments &&
    doc.steps.some((step) => adjustmentCandidate(doc, step))
      ? { canInspectAdjustments: true as const }
      : {}),
    ...(!model && config.mexericaBergaDeliveryGroups ? { focusPending: true as const } : {}),
    steps: doc.steps.map((step) => ({
      index: step.index,
      botId: step.botId,
      title: step.title,
      status: step.status,
      ...(config.mexericaBergaDeliveryGroups && step.delivery ? { delivery: step.delivery } : {}),
      ...(step.prepared ? { sessionId: step.sessionId } : {}),
      ...(open && step.prepared && step.status === 'failed' && step.reasonCode === RUN_CRASHED
        ? { canOpenInterruptedTask: true as const }
        : {}),
      ...(open && step.status === 'pending' && !step.reason
        ? { blockedBy: viewDependencies(doc, step) }
        : {}),
      ...(step.reason ? { reason: step.reason } : {}),
      ...(step.reasonCode ? { reasonCode: step.reasonCode } : {}),
      ...(step.outcome
        ? {
            outcome: {
              kind: step.outcome.kind,
              summary: step.outcome.summary,
              ...(model
                ? {}
                : { evidence: step.outcome.evidence, remaining: step.outcome.remaining }),
              at: step.outcome.at.toISOString(),
            },
          }
        : {}),
      ...untilView(step, audience),
      ...reviewerView(step),
      ...(step.heldReport ? { held: true as const } : {}),
      ...(step.route
        ? {
            route: {
              ...(step.route.runtimeId ? { runtimeId: step.route.runtimeId } : {}),
              ...(step.route.model ? { model: step.route.model } : {}),
              ...(step.route.effort ? { effort: step.route.effort } : {}),
              reason: step.route.reason,
            },
          }
        : {}),
    })),
  }
}
