// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { logError } from '@/lib/observability'
import { isSensitiveSecretRequest } from '@/mexerica/slack-decision-blocks'
import { reconcileSlackDecisionCards } from '@/mexerica/slack-decision-reconcile'

import { agentConversations } from './shared'

import type { InputRequest, SlackDecisionMessageRef } from './pending-decision'
import type { AgentConversation } from './shared'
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
}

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

/** Takes a request off the list and returns the closed record; null when it was not on it. */
export async function closeInputRequestRecord(
  filter: Filter<AgentConversation>,
  id: string,
  outcome: ClosedInputRequest['outcome'],
  session?: ClientSession,
  messageId?: string,
  options?: CloseInputRequestOptions,
): Promise<ClosedInputRequest | null> {
  const open = await agentConversations().findOne(filter, {
    projection: { inputRequests: 1 },
    ...(session && { session }),
  })
  const request = open?.inputRequests?.find((entry) => entry.id === id)

  if (!request) return null
  const sensitive = isSensitiveSecretRequest(request)
  const effectiveResolution: DecisionClosureMeta = options?.resolution
    ? { ...options.resolution, ...(sensitive ? { sensitive: true } : {}) }
    : {
        source: 'mexerica',
        kind: outcome === 'withdrawn' ? 'withdrawn' : 'answered',
        ...(sensitive ? { sensitive: true } : {}),
      }
  const hasSlackMessages = Boolean(request.slackMessages?.length)
  const storeResolution =
    hasSlackMessages ||
    options?.resolution?.source === 'slack' ||
    options?.resolution?.kind === 'dismissed' ||
    options?.resolution?.kind === 'expired'
  const closed: ClosedInputRequest = {
    id,
    question: request.question,
    outcome,
    ...(messageId && { messageId }),
    ...(storeResolution ? { resolution: effectiveResolution } : {}),
    ...(hasSlackMessages ? { slackMessages: request.slackMessages } : {}),
  }
  const result = await agentConversations().updateOne(
    filter,
    {
      $pull: { inputRequests: { id } },
      $push: { closedInputRequests: { $each: [closed], $slice: -CLOSED_KEPT } },
    },
    ...(session ? [{ session }] : []),
  )

  if (result.matchedCount === 0) return null
  if (!options?.skipSlackReconcile && request.slackMessages?.length) {
    void reconcileSlackDecisionCards(
      { id, question: request.question, slackMessages: request.slackMessages, sensitive },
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
