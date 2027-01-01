// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { Collection } from 'mongodb'

import { withTransaction } from '@/lib/db'
import { logError } from '@/lib/observability'
import { closedDetails } from '@/mexerica/option-images/closed'
import { isSensitiveSecretRequest } from '@/mexerica/slack-decision-format'
import { slackDecisionCardHooks } from '@/mexerica/slack-decision-hooks'
import { getHeldRequestLease, runSerializedForRequest } from '@/mexerica/slack-decision-sync'

import {
  CLOSED_INPUT_REQUESTS_KEPT,
  buildAtomicClosePipeline,
} from './closed-input-requests-pipeline'
import { agentConversations } from './shared'

import type { InputRequest, SlackDecisionMessageRef } from './pending-decision'
import type { AgentConversation } from './shared'
import type { WaitingAnswer } from '@/lib/agent/waiting-answers'
import type { StatedAnswer } from '@/mexerica/berga/answer-suggestions'
import type { SlackCardLeaseGuard } from '@/mexerica/slack-decision-sync'
import type { ClientSession, Filter, ObjectId } from 'mongodb'

/** Mexerica: structured closure metadata for lossless bidirectional Slack reconciliation. */
export type DecisionClosureMeta = {
  source: 'slack' | 'mexerica'
  kind: 'answered' | 'dismissed' | 'withdrawn' | 'expired'
  slackUserId?: string
  chosenOption?: string
  sensitive?: boolean
}

export type CloseInputRequestOptions = {
  resolution?: DecisionClosureMeta
  skipSlackReconcile?: boolean
  waitingAnswer?: WaitingAnswer
}
const strField = (v: unknown) => (typeof v === 'string' ? v : undefined)

/** What became of a request after it left the list, so a link to it still reads. */
export type ClosedInputRequest = {
  id: string
  question: string
  /** A dismissal reads as answered: the owner closed it. */
  outcome: 'answered' | 'withdrawn' | 'answered_in_chat'
  messageId?: string
  resolution?: DecisionClosureMeta
  slackMessages?: SlackDecisionMessageRef[]
  /** Mexerica: the owner's own answer, so Berga can suggest it when the same question returns. */
  stated?: StatedAnswer
  /** Mexerica (MEP-1782): the automation's stop point it asked about. */
  stopPoint?: string
  /** Mexerica (MEP-1782): every stop point of the run that asked, for the turn its answer starts. */
  runStopPoints?: string[]
  /** Mexerica: kept so the card of a closed question still shows its owner the pictures. */
  optionDetails?: NonNullable<InputRequest['optionDetails']>
  questions?: NonNullable<InputRequest['questions']>
}

function resolveClosureMeta(
  request: InputRequest,
  outcome: ClosedInputRequest['outcome'],
  resolution?: DecisionClosureMeta,
): { sensitive: boolean; effectiveResolution: DecisionClosureMeta } {
  const sensitive = isSensitiveSecretRequest(request)
  const effectiveResolution: DecisionClosureMeta = resolution
    ? { ...resolution, ...(sensitive ? { sensitive: true } : {}) }
    : {
        source: 'mexerica',
        kind: outcome === 'withdrawn' ? 'withdrawn' : 'answered',
        ...(sensitive ? { sensitive: true } : {}),
      }

  return { sensitive, effectiveResolution }
}

/** Takes a request off the list and returns the closed record; null when it was not on it. */
export async function closeInputRequestRecord(
  filter: Filter<AgentConversation>,
  id: string,
  outcome: ClosedInputRequest['outcome'],
  session?: ClientSession,
  messageId?: string,
  options?: CloseInputRequestOptions,
): Promise<ClosedInputRequest | null> {
  const collection = agentConversations()
  const isMongoCollection = (collection as unknown) instanceof Collection
  const runClose = async (activeSession?: ClientSession, activeLease?: SlackCardLeaseGuard) => {
    const open = await collection.findOne(filter, {
      projection: { inputRequests: 1, sessionId: 1, teamId: 1, userId: 1 },
      ...(activeSession && { session: activeSession }),
    })
    const request = open?.inputRequests?.find((entry) => entry.id === id)

    if (!request) return null
    const { sensitive, effectiveResolution } = resolveClosureMeta(
      request,
      outcome,
      options?.resolution,
    )
    const observedRefs = request.slackMessages ?? []
    const forceResolution = options?.resolution?.source === 'slack'
    const wantsResolution = (refs: readonly unknown[], pending?: boolean) =>
      refs.length > 0 || pending === true || forceResolution
    const closed: ClosedInputRequest = {
      id,
      question: request.question,
      ...(request.stopPoint && { stopPoint: request.stopPoint }),
      ...(request.runStopPoints && { runStopPoints: request.runStopPoints }),
      ...closedDetails(request),
      outcome,
      ...(messageId && { messageId }),
      ...(wantsResolution(observedRefs, request.slackPublishPending) && {
        resolution: effectiveResolution,
      }),
      ...(observedRefs.length > 0 && { slackMessages: observedRefs }),
    }
    let actualRefs = observedRefs
    let teamId = open?.teamId ?? strField(filter.teamId)
    let sessionId = open?.sessionId ?? strField(filter.sessionId)
    let ownerUserId = open?.userId ?? strField(filter.userId)
    const fenceLease = activeLease ?? (sessionId ? getHeldRequestLease(sessionId, id) : undefined)

    if (isMongoCollection) {
      await fenceLease?.assertOwnedInSession(activeSession)
      const pipeline = buildAtomicClosePipeline({
        id,
        outcome,
        messageId,
        effectiveResolution,
        forceResolution,
        waitingAnswer: options?.waitingAnswer,
      })
      const beforeDoc = await collection.findOneAndUpdate(filter, pipeline, {
        projection: { inputRequests: 1, sessionId: 1, teamId: 1, userId: 1 },
        returnDocument: 'before',
        ...(activeSession && { session: activeSession }),
      })

      if (!beforeDoc) return null
      teamId = beforeDoc.teamId ?? teamId
      sessionId = beforeDoc.sessionId || sessionId
      ownerUserId = beforeDoc.userId || ownerUserId
      const actualRequest = beforeDoc.inputRequests?.find((entry) => entry.id === id)

      if (actualRequest) {
        closed.question = actualRequest.question
        actualRefs = actualRequest.slackMessages ?? []
        if (actualRefs.length > 0) closed.slackMessages = actualRefs
        if (wantsResolution(actualRefs, actualRequest.slackPublishPending)) {
          closed.resolution = effectiveResolution
        }
      }
    } else {
      await fenceLease?.assertOwnedInSession()
      const update = {
        $pull: { inputRequests: { id } },
        $push: {
          closedInputRequests: { $each: [closed], $slice: -CLOSED_INPUT_REQUESTS_KEPT },
          ...(options?.waitingAnswer && { waitingAnswers: options.waitingAnswer }),
        },
      }
      const result = await collection.updateOne(
        filter,
        update,
        ...(activeSession ? [{ session: activeSession }] : []),
      )

      if (result.matchedCount === 0) return null
    }

    return { closed, actualRefs, sensitive, effectiveResolution, teamId, sessionId, ownerUserId }
  }
  const runFencedClose = async (lease: SlackCardLeaseGuard) => {
    if (!isMongoCollection) return runClose(undefined, lease)
    const txState: { result: Awaited<ReturnType<typeof runClose>> } = { result: null }

    await withTransaction(async (txSession) => {
      txState.result = await runClose(txSession, lease)
    })

    return txState.result
  }
  const lockSessionId = !session
    ? (strField(filter.sessionId) ??
      (await collection.findOne(filter, { projection: { sessionId: 1 } }))?.sessionId)
    : undefined
  const outcomeRecord = session
    ? await runClose(session)
    : lockSessionId
      ? await runSerializedForRequest(lockSessionId, id, runFencedClose)
      : await runClose()

  if (!outcomeRecord) return null
  const { closed, actualRefs, sensitive, effectiveResolution, teamId, sessionId, ownerUserId } =
    outcomeRecord

  // Never dispatch Slack side effects before a MongoDB transaction commits.
  if (
    !session &&
    !options?.skipSlackReconcile &&
    actualRefs.length > 0 &&
    sessionId &&
    ownerUserId
  ) {
    const req = { id, sessionId, ownerUserId, teamId, question: closed.question }

    void (async () =>
      slackDecisionCardHooks().reconcile(
        { ...req, slackMessages: actualRefs, sensitive },
        effectiveResolution,
      ))().catch((error: unknown) => {
      logError('agent.decision.slack_reconcile_failed', error, { request_id: id })
    })
  }

  return closed
}

/** Takes a request off the list and keeps what became of it; false when it was not on it. */
export async function closeInputRequest(
  filter: Filter<AgentConversation>,
  id: string,
  outcome: ClosedInputRequest['outcome'],
  session?: ClientSession,
  messageId?: string,
  options?: CloseInputRequestOptions,
): Promise<boolean> {
  return Boolean(await closeInputRequestRecord(filter, id, outcome, session, messageId, options))
}

/** Closes the open requests `which` picks in the conversations `filter` matches, keeping what became of each. */
export async function closeInputRequestsWhere(
  filter: Filter<AgentConversation>,
  which: (request: InputRequest) => boolean,
  outcome: ClosedInputRequest['outcome'],
  resolution?: DecisionClosureMeta,
): Promise<void> {
  const conversations = (await agentConversations()
    .find(filter, { projection: { sessionId: 1, inputRequests: 1 } })
    .toArray()) as { _id?: ObjectId; sessionId: string; inputRequests?: InputRequest[] }[]

  for (const { _id, sessionId, inputRequests = [] } of conversations)
    for (const { id } of inputRequests.filter(which))
      await closeInputRequest(
        { ...(_id ? { _id } : { sessionId }), 'inputRequests.id': id },
        id,
        outcome,
        undefined,
        undefined,
        resolution ? { resolution } : undefined,
      )
}
