// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { agentMessages } from '@/lib/agent/db/shared'
import { AppError } from '@/lib/errors'

import { linkProvider, supportsDelivery } from './providers'
import { bridgeLinks, channelGuard, live, member, source } from './store'
import { canFetch } from './turn-deadline'

import type { Grant, Scope, Turn } from './store'
import type { ClientSession } from 'mongodb'

type Evidence = Pick<
  Turn,
  | 'state'
  | 'createdAt'
  | 'expiresAt'
  | 'claimUntil'
  | 'attempt'
  | 'noticeAcceptedAt'
  | 'fetchedAt'
  | 'answeredAt'
>
export type StoredReceipt = Evidence & { linkId: string; epoch: string }

const REQUEST_PREFIX = 'bridge-request-'
const visibleReceiptMessage = {
  moderationRemovedAt: { $exists: false },
  textRemovedAt: { $exists: false },
} as const

export const requestMessageId = (id: string) => `${REQUEST_PREFIX}${id}`

function outstanding({ state, expiresAt }: Evidence, now: Date) {
  return expiresAt > now && (state === 'pending' || state === 'claimed')
}

function receiptState({ state, expiresAt, claimUntil }: Evidence, now: Date) {
  if (state === 'answered' || state === 'canceled') return state
  if (expiresAt <= now) return 'expired'
  if (state === 'claimed' && claimUntil !== undefined && claimUntil <= now) return 'recoverable'

  return state
}

export function deliveryDates(evidence: Evidence) {
  const { noticeAcceptedAt, fetchedAt, answeredAt } = evidence

  return {
    ...(noticeAcceptedAt && { noticeAcceptedAt: noticeAcceptedAt.toISOString() }),
    ...(fetchedAt && { fetchedAt: fetchedAt.toISOString() }),
    ...(answeredAt && { answeredAt: answeredAt.toISOString() }),
  }
}

function receipt(requestId: string, linkId: string, evidence: Evidence, now: Date) {
  const { createdAt, expiresAt, claimUntil } = evidence
  const attempt = evidence.attempt ?? (claimUntil ? (1 as const) : undefined)

  return {
    requestId,
    linkId,
    state: receiptState(evidence, now),
    ...(createdAt && { createdAt: createdAt.toISOString() }),
    expiresAt: expiresAt.toISOString(),
    ...(attempt && { attempt }),
    ...deliveryDates(evidence),
  }
}

/** Copies only evidence to the original message, under the same retention rules as its text. */
export async function saveReceipts(
  scope: Scope,
  linkId: string,
  turns: Turn[],
  session: ClientSession,
) {
  if (!turns.length) return
  await agentMessages().bulkWrite(
    turns.map((turn) => {
      const {
        epoch,
        state,
        createdAt,
        expiresAt,
        claimUntil,
        attempt,
        noticeAcceptedAt,
        fetchedAt,
        answeredAt,
      } = turn
      const evidence: StoredReceipt = {
        linkId,
        epoch,
        state,
        expiresAt,
        ...(createdAt && { createdAt }),
        ...(claimUntil && { claimUntil }),
        ...(attempt && { attempt }),
        ...(noticeAcceptedAt && { noticeAcceptedAt }),
        ...(fetchedAt && { fetchedAt }),
        ...(answeredAt && { answeredAt }),
      }

      return {
        updateOne: {
          filter: {
            ...visibleReceiptMessage,
            userId: scope.userId,
            sessionId: turn.channel,
            messageId: requestMessageId(turn.id),
          },
          update: { $set: { externalBotReceipt: evidence } },
        },
      }
    }),
    { session, ordered: false },
  )
}

export async function cancelOpenReceipts(
  scope: Scope,
  id: string,
  channel: string | undefined,
  session: ClientSession,
) {
  const link = await source(scope, id, session)

  if (!link || !supportsDelivery(linkProvider(link))) return
  const epochs = new Set(
    link.grants
      .filter((grant) => !channel || grant.channel === channel)
      .map((grant) => grant.epoch),
  )
  const canceled = link.turns.flatMap((turn) =>
    epochs.has(turn.epoch) && outstanding(turn, link.mongoNow)
      ? [{ ...turn, state: 'canceled' as const }]
      : [],
  )

  if (!canceled.length) return
  await bridgeLinks().updateOne(
    { _id: id },
    { $set: { 'turns.$[target].state': 'canceled' } },
    { session, arrayFilters: [{ 'target.id': { $in: canceled.map((turn) => turn.id) } }] },
  )
  await saveReceipts(scope, id, canceled, session)
}

export function conversationDelivery(grant: Grant, linkId: string, turns: Turn[], now: Date) {
  const eligible = grant.paused ? [] : turns.filter((turn) => turn.state !== 'canceled')
  const pending = eligible.filter((turn) => outstanding(turn, now))
  const recent = eligible.filter((turn) => !outstanding(turn, now)).slice(-40)

  return {
    lastCheckInAt: grant.lastCheckInAt?.toISOString() ?? null,
    pendingCount: pending.length,
    recoverableCount: pending.filter((turn) => turn.state === 'claimed' && canFetch(turn, now))
      .length,
    receipts: [...pending, ...recent].map((turn) => receipt(turn.id, linkId, turn, now)),
  }
}

export async function canViewReceipts(scope: Scope, channel: string) {
  try {
    await channelGuard(scope, channel)

    return true
  } catch (error) {
    if (error instanceof AppError && error.code === 'bridge_unavailable') return false
    throw error
  }
}

export async function requestReceipts(scope: Scope, channel: string, requestIds: string[]) {
  await member(scope)
  await channelGuard(scope, channel)
  const messages = await agentMessages()
    .aggregate<{ messageId: string; externalBotReceipt: StoredReceipt; now: Date }>([
      {
        $match: {
          ...visibleReceiptMessage,
          userId: scope.userId,
          sessionId: channel,
          messageId: { $in: requestIds.map(requestMessageId) },
          externalBotReceipt: { $exists: true },
        },
      },
      { $project: { messageId: 1, externalBotReceipt: 1, now: '$$NOW' } },
    ])
    .toArray()
  const unfinished = messages.flatMap(({ externalBotReceipt: saved, now }) =>
    outstanding(saved, now) ? [saved.linkId] : [],
  )
  const bindings = unfinished.length
    ? await bridgeLinks()
        .find(
          { ...live(scope), _id: { $in: unfinished }, bearer: { $exists: true } },
          { projection: { grants: 1 } },
        )
        .toArray()
    : []
  const active = new Set(
    bindings.flatMap(({ grants }) =>
      grants
        .filter((grant) => grant.channel === channel && !grant.paused)
        .map((grant) => grant.epoch),
    ),
  )

  return {
    receipts: messages.flatMap(({ messageId, externalBotReceipt: saved, now }) => {
      if (outstanding(saved, now) && !active.has(saved.epoch)) return []

      return [receipt(messageId.slice(REQUEST_PREFIX.length), saved.linkId, saved, now)]
    }),
  }
}
