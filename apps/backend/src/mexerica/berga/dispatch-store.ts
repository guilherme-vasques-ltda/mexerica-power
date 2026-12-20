import { db } from '@/lib/db'
import { AppError } from '@/lib/errors'

import type { BergaOutcomeKind } from './step-outcome'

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
export type BergaRequestStatus = 'running' | 'done' | 'failed' | 'stopped'
export type BergaRoute = {
  runtimeId?: string
  model?: string
  effort?: string
  reason: string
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

export type StoredHeldReport = {
  status: BergaStepStatus
  kind?: BergaOutcomeKind
  summary: string
  reportId: string
  at: Date
}

export type StoredStep = Required<Pick<BergaStep, 'botId' | 'title' | 'prompt' | 'dependsOn'>> &
  Pick<BergaStep, 'runtimeId' | 'model' | 'effort'> & {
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
    /** The exact brief the Task got; a retry must send the same one. Never listed. */
    brief?: string
    prepared?: boolean
    reportId?: string
    summary?: string
    reportedAt?: Date
    /** The structured closing report; once present, later reports are held instead of replacing it. */
    outcome?: StoredOutcome
    /** A different report that arrived after the outcome, kept for the owner to review. */
    heldReport?: StoredHeldReport
    startingAt?: Date
    startedAt?: Date
    finishedAt?: Date
    /** The one event this step had confirmed in its call, once it set out to create it (voice/relay/event-by-voice.ts). */
    voiceEvent?: string
  }

export type BergaRequestDoc = {
  _id: string
  userId: string
  teamId: string
  originSessionId: string
  originChannelId?: string
  /**
   * The chat that asked was held as started from a live call when this was made. Written with the
   * request and never changed: every step of it is born held too (voice/relay/origin.ts).
   */
  voice?: true
  /** The call it was confirmed in: its steps start only while that call's permission holds. */
  voiceCallId?: string
  slot?: number
  parkedSlot?: number
  turnKey: string
  stepsHash: string
  locale: string
  title: string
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

export const LIMITS = {
  steps: 6,
  openRequests: 5,
  parkedRequests: 5,
  title: 120,
  prompt: 6000,
  turnKey: 200,
  summary: 1500,
  evidence: 2000,
  remaining: 1000,
  noticeSummary: 200,
  reason: 300,
  deadlineMs: 2 * 60 * 60_000,
  startLeaseMs: 2 * 60_000,
  deliveryLeaseMs: 5 * 60_000,
  // A running step with no run, question, queued message or report this long has stopped.
  stallMs: 5 * 60_000,
}

const TERMINAL: ReadonlySet<BergaStepStatus> = new Set([
  'ready',
  'done',
  'blocked',
  'failed',
  'stopped',
  'skipped',
])

export const isTerminal = (status: BergaStepStatus) => TERMINAL.has(status)
export const isSatisfied = (status: BergaStepStatus) => status === 'done' || status === 'ready'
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

export type BergaStepOutcomeView = {
  kind: BergaOutcomeKind
  summary: string
  evidence?: string
  remaining?: string
  at: string
}

export type BergaRequestView = {
  id: string
  title: string
  status: BergaRequestStatus
  createdAt: string
  updatedAt: string
  originSessionId: string
  canStop: boolean
  steps: {
    index: number
    botId: string
    title: string
    status: BergaStepStatus
    sessionId?: string
    canOpenInterruptedTask?: true
    reason?: string
    reasonCode?: BergaReasonCode
    outcome?: BergaStepOutcomeView
    held?: true
    route?: Omit<BergaRoute, 'receiptId'>
  }[]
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
    steps: doc.steps.map((step) => ({
      index: step.index,
      botId: step.botId,
      title: step.title,
      status: step.status,
      ...(step.prepared ? { sessionId: step.sessionId } : {}),
      ...(open && step.prepared && step.status === 'failed' && step.reasonCode === RUN_CRASHED
        ? { canOpenInterruptedTask: true as const }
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

/** Whether this Task is a step of a request made while the chat that asked was held by a live call. */
export const bergaVoiceStep = async (sessionId: string) =>
  (await bergaRequests().findOne(
    { 'steps.sessionId': sessionId, voice: true },
    { projection: { _id: 1 } },
  )) !== null
