// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { Collection } from 'mongodb'

import { logError } from '@/lib/observability'
import { isSensitiveSecretRequest } from '@/mexerica/slack-decision-format'
import { reconcileSlackDecisionCards } from '@/mexerica/slack-decision-reconcile'

import { agentConversations } from './shared'

import type { InputRequest, SlackDecisionMessageRef } from './pending-decision'
import type { AgentConversation } from './shared'
import type { WaitingAnswer } from '@/lib/agent/waiting-answers'
import type { ClientSession, Document, Filter, ObjectId } from 'mongodb'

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
}

/** The latest closed requests a conversation keeps; older links read as unavailable. */
const CLOSED_KEPT = 50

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

/**
 * Single atomic MongoDB aggregation-pipeline update that removes `id` from `inputRequests`
 * and appends `closedInputRequests` using the live `slackPublishPending` / `slackMessages`
 * on the document at commit time, eliminating any intermediate state without `resolution`.
 */
function buildAtomicClosePipeline(args: {
  id: string
  outcome: ClosedInputRequest['outcome']
  messageId?: string
  effectiveResolution: DecisionClosureMeta
  forceResolution: boolean
  waitingAnswer?: WaitingAnswer
}): Document[] {
  const { id, outcome, messageId, effectiveResolution, forceResolution, waitingAnswer } = args
  const baseClosed: Record<string, unknown> = {
    id: { $literal: id },
    question: '$$req.question',
    outcome: { $literal: outcome },
    ...(messageId ? { messageId: { $literal: messageId } } : {}),
    ...(forceResolution ? { resolution: { $literal: effectiveResolution } } : {}),
  }
  const closedEntryExpr = {
    $let: {
      vars: {
        req: {
          $arrayElemAt: [
            {
              $filter: {
                input: { $ifNull: ['$inputRequests', []] },
                as: 'item',
                cond: { $eq: ['$$item.id', { $literal: id }] },
              },
            },
            0,
          ],
        },
      },
      in: {
        $let: {
          vars: {
            refs: {
              $cond: [{ $isArray: '$$req.slackMessages' }, '$$req.slackMessages', []],
            },
            hasPending: { $eq: ['$$req.slackPublishPending', true] },
          },
          in: {
            $mergeObjects: [
              baseClosed,
              ...(forceResolution
                ? []
                : [
                    {
                      $cond: [
                        { $or: [{ $gt: [{ $size: '$$refs' }, 0] }, '$$hasPending'] },
                        { resolution: { $literal: effectiveResolution } },
                        {},
                      ],
                    },
                  ]),
              {
                $cond: [{ $gt: [{ $size: '$$refs' }, 0] }, { slackMessages: '$$refs' }, {}],
              },
            ],
          },
        },
      },
    },
  }

  return [
    {
      $set: {
        inputRequests: {
          $filter: {
            input: { $ifNull: ['$inputRequests', []] },
            as: 'item',
            cond: { $ne: ['$$item.id', { $literal: id }] },
          },
        },
        closedInputRequests: {
          $slice: [
            { $concatArrays: [{ $ifNull: ['$closedInputRequests', []] }, [closedEntryExpr]] },
            -CLOSED_KEPT,
          ],
        },
        ...(waitingAnswer
          ? {
              waitingAnswers: {
                $concatArrays: [
                  { $ifNull: ['$waitingAnswers', []] },
                  [{ $literal: waitingAnswer }],
                ],
              },
            }
          : {}),
      },
    },
  ]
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
  const open = await collection.findOne(filter, {
    projection: { inputRequests: 1, sessionId: 1, teamId: 1, userId: 1 },
    ...(session && { session }),
  })
  const request = open?.inputRequests?.find((entry) => entry.id === id)

  if (!request) return null
  const { sensitive, effectiveResolution } = resolveClosureMeta(
    request,
    outcome,
    options?.resolution,
  )
  const observedRefs = request.slackMessages ?? []
  const storeResolution =
    observedRefs.length > 0 ||
    request.slackPublishPending === true ||
    options?.resolution?.source === 'slack'
  const closed: ClosedInputRequest = {
    id,
    question: request.question,
    outcome,
    ...(messageId && { messageId }),
    ...(storeResolution ? { resolution: effectiveResolution } : {}),
    ...(observedRefs.length > 0 ? { slackMessages: observedRefs } : {}),
  }
  const update = {
    $pull: { inputRequests: { id } },
    $push: {
      closedInputRequests: { $each: [closed], $slice: -CLOSED_KEPT },
      ...(options?.waitingAnswer ? { waitingAnswers: options.waitingAnswer } : {}),
    },
  }
  let actualRefs = observedRefs
  let teamId = open?.teamId ?? strField(filter.teamId)
  let sessionId = open?.sessionId ?? strField(filter.sessionId)
  let ownerUserId = open?.userId ?? strField(filter.userId)
  const isMongoCollection = (collection as unknown) instanceof Collection

  if (isMongoCollection) {
    const pipeline = buildAtomicClosePipeline({
      id,
      outcome,
      messageId,
      effectiveResolution,
      forceResolution: options?.resolution?.source === 'slack',
      waitingAnswer: options?.waitingAnswer,
    })
    const beforeDoc = await collection.findOneAndUpdate(filter, pipeline, {
      projection: { inputRequests: 1, sessionId: 1, teamId: 1, userId: 1 },
      returnDocument: 'before',
      ...(session && { session }),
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
      if (
        actualRefs.length > 0 ||
        actualRequest.slackPublishPending === true ||
        options?.resolution?.source === 'slack'
      ) {
        closed.resolution = effectiveResolution
      }
    }
  } else {
    const result = await collection.updateOne(filter, update, ...(session ? [{ session }] : []))

    if (result.matchedCount === 0) return null
  }

  // Never dispatch Slack side effects before a MongoDB transaction commits.
  const canReconcile = !session && !options?.skipSlackReconcile && actualRefs.length > 0

  if (canReconcile && sessionId && ownerUserId) {
    const req = { id, sessionId, ownerUserId, teamId, question: closed.question }

    void reconcileSlackDecisionCards(
      { ...req, slackMessages: actualRefs, sensitive },
      effectiveResolution,
    ).catch((error: unknown) => {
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
