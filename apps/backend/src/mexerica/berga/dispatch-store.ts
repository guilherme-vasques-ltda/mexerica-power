import { methodExplanation } from '../bot-packages/required-method'

import { ceilingView, consultationView, stepRouteView } from './dispatch-view'
import { reviewerView } from './reviewer-view'
import { adjustmentCandidate } from './step-adjustment-candidate'
import { isAwaitingOutcome, isSettled, isTerminal, RUN_CRASHED } from './step-status'
import { untilView } from './until/view'

import type { StoredConsultation } from './consultation'
import type { DeadlineRef } from './deadline-reference'
import type { CeilingWait } from './dispatch-ceiling'
import type { Correction } from './dispatch-corrections'
import type { MethodWait } from './dispatch-method'
import type { BergaRequestView } from './dispatch-view'
import type { ProjectOfStep } from './project-bots'
import type { RequestSource } from './request-source'
import type { ReviewerPick } from './reviewer-pick'
import type { RouteChoice } from './routing-choice'
import type { SentAction } from './sent-once'
import type { BergaOutcomeKind } from './step-outcome'
import type { MethodPin, RequiredMethod } from '../bot-packages/required-method'
import type { BergaUntil, StoredRepeat } from './until/types'

import { config } from '@/config'
import { db } from '@/lib/db'

export { setupBergaDispatch } from './dispatch-indexes'
export { LIMITS } from './dispatch-limits'
export {
  isAwaitingOutcome,
  isCrashed,
  isSettled,
  isTerminal,
  MISSING_OUTCOME,
  RUN_CRASHED,
} from './step-status'
export type { BergaRequestView } from './dispatch-view'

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
  method?: RequiredMethod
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
export type BergaRequestStatus = 'running' | 'done' | 'failed' | 'stopped'
export type BergaRoute = {
  runtimeId?: string
  model?: string
  effort?: string
  reason: string
  /** The reason as data; absent on steps routed before it existed. */
  choice?: RouteChoice
  policyRevision?: number
  receiptId?: string
}

export type StoredOutcome = {
  kind: BergaOutcomeKind
  summary: string
  evidence: string
  remaining: string
  reportId: string
  at: Date
}

export type StoredHeldReport = Pick<StoredOutcome, 'summary' | 'reportId' | 'at'> & {
  status: BergaStepStatus
  kind?: BergaOutcomeKind
}

export type StoredStep = Required<Pick<BergaStep, 'botId' | 'title' | 'prompt' | 'dependsOn'>> &
  Pick<BergaStep, 'runtimeId' | 'model' | 'effort' | 'until' | 'method' | 'projectDeadline'> & {
    deadlineCheckId?: string
    reviewStamp?: string
    methodPin?: MethodPin
    methodWait?: MethodWait
    methodResumeAt?: Date
    ceilingWait?: CeilingWait
    /** The person passed the ceiling for this start, or for this one retry. */
    ceilingOverride?: 'start' | 'retry'
    index: number
    /** The project whose Agent does it. */
    project?: ProjectOfStep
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
    /** When its Task last ended unexpectedly: what left before then may be done twice. */
    lastCrashAt?: Date
    /** When the one automatic retry of a stalled step began. */
    retriedAt?: Date
    retryId?: string
    retryRespondedAt?: Date
    /** What its Task put outside, so asking it again does not do it twice. */
    sent?: SentAction[]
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
    consultation?: StoredConsultation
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
  corrections?: Correction[]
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

/** The steps this step depends on, within the same request. */
export const dependenciesOf = (doc: BergaRequestDoc, step: StoredStep) =>
  (step.dependsOn ?? []).flatMap((index) => doc.steps[index] ?? [])

export const isSatisfied = (step: Pick<StoredStep, 'status' | 'reasonCode'>) =>
  step.status === 'done' || (step.status === 'ready' && !isAwaitingOutcome(step))

/** A step whose Task may be running now, and so may need a stop. */
export const isLive = (step: StoredStep) =>
  step.status === 'starting' || step.status === 'running' || step.status === 'waiting'

/** One step can be stopped by itself while its request goes on. */
export const canStopStep = (doc: BergaRequestDoc, step: StoredStep) =>
  doc.status === 'running' &&
  !doc.stopRequestedAt &&
  !doc.expiringAt &&
  (!isTerminal(step.status) || isAwaitingOutcome(step))

export const clip = (text: string, max: number) =>
  text.length > max ? `${text.slice(0, max - 1)}…` : text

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
    steps: doc.steps.map((step) => ({
      index: step.index,
      botId: step.botId,
      title: step.title,
      ...(step.project ? { project: step.project } : {}),
      status: step.status,
      ...(!model && step.status === 'running' && step.retriedAt
        ? {
            recoveryAttempted: true as const,
            ...(step.retryRespondedAt ? { recoveryResponded: true as const } : {}),
          }
        : {}),
      ...(step.prepared ? { sessionId: step.sessionId } : {}),
      ...(!model && canStopStep(doc, step) ? { canStop: true as const } : {}),
      ...(open && step.prepared && step.status === 'failed' && step.reasonCode === RUN_CRASHED
        ? { canOpenInterruptedTask: true as const }
        : {}),
      ...(open && step.status === 'pending' && !step.reason
        ? { blockedBy: viewDependencies(doc, step) }
        : {}),
      ...(model && step.method && step.methodWait && step.status === 'waiting'
        ? {
            reason: methodExplanation(step.method, step.methodWait.problem),
            methodWait: step.methodWait,
          }
        : step.reason
          ? { reason: step.reason }
          : {}),
      ...(step.reasonCode ? { reasonCode: step.reasonCode } : {}),
      ...(model ? {} : ceilingView(step)),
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
      ...(model ? {} : consultationView(step.consultation)),
      ...(step.heldReport ? { held: true as const } : {}),
      ...(step.route ? { route: stepRouteView(step.route, model) } : {}),
    })),
  }
}
