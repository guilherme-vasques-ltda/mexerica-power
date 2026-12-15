// MEP-796: a send whose sender chose to hold it for an offline computer, up to 24 hours.
// The session queue keeps its place; this record keeps the consent, the deadline, the
// message in full and the outcome, so a restart, a cancel or a late reconnect never runs
// it twice or after its time.
import { randomUUID } from 'node:crypto'

import { MongoServerError } from 'mongodb'

import { parseLocalRuntimeId } from '@/lib/agent/devices/local-runtime/address'
import { db } from '@/lib/db'
import { AppError } from '@/lib/errors'

import type { PendingUserMessage } from '@/lib/agent/pending-message-types'

export const COMPUTER_WAIT_MAX_MS = 24 * 60 * 60_000
/** How often a held send looks at its computer again when no reconnect wakes it. */
export const COMPUTER_WAIT_RECHECK_MS = 60_000
/** An expired, failed or cancelled send stays recoverable as a draft this long. */
export const COMPUTER_WAIT_DRAFT_RETENTION_MS = 30 * 24 * 60 * 60_000
/** A start that neither handed the send over nor put it back within this is looked at again. */
export const COMPUTER_WAIT_STALE_DISPATCH_MS = 5 * 60_000

/**
 * `waiting` until a turn starts on it; `dispatching` while one does, and back to `waiting`
 * when the runtime never took it; `dispatched` once the agent answered. The rest are final:
 * nothing returns from them to a run without a new send.
 */
export type ComputerWaitStatus =
  'waiting' | 'dispatching' | 'dispatched' | 'cancelled' | 'expired' | 'failed'

export const RECOVERABLE: readonly ComputerWaitStatus[] = ['cancelled', 'expired', 'failed']

export type ComputerWait = {
  _id: string
  teamId: string
  sessionId: string
  /** The conversation's owner, whose session queue holds the send. */
  ownerUserId: string
  /** Who sent it and chose to wait; only they cancel it or recover it. */
  actorUserId: string
  intentId: string
  messageId: string
  runtimeId: string
  runtimeLabel?: string
  /** The computer's owner and device for a local runtime: its reconnect wakes the send. */
  deviceOwnerUserId?: string
  deviceId?: string
  status: ComputerWaitStatus
  acceptedAt: Date
  expiresAt: Date
  updatedAt: Date
  attempts: number
  dispatchStartedAt?: Date
  terminalAt?: Date
  terminalReason?: string
  /** The queued send in full; dropped once it ran or its draft was discarded. */
  item?: PendingUserMessage
  draftDismissedAt?: Date
  /** Erased after this (TTL); only set once the record is settled. */
  purgeAt?: Date
}

export const computerWaits = () => db().collection<ComputerWait>('mexerica_computer_waits')

export async function setupComputerWaitIndexes(): Promise<void> {
  await computerWaits().createIndex(
    { teamId: 1, sessionId: 1, actorUserId: 1, intentId: 1 },
    { unique: true, name: 'computer_wait_intent_unique' },
  )
  await computerWaits().createIndex(
    { teamId: 1, sessionId: 1, messageId: 1 },
    { unique: true, name: 'computer_wait_message_unique' },
  )
  await computerWaits().createIndex(
    { deviceOwnerUserId: 1, deviceId: 1, status: 1 },
    { name: 'computer_wait_device', partialFilterExpression: { status: 'waiting' } },
  )
  await computerWaits().createIndex({ status: 1, expiresAt: 1 }, { name: 'computer_wait_due' })
  await computerWaits().createIndex(
    { teamId: 1, sessionId: 1, actorUserId: 1, updatedAt: -1 },
    { name: 'computer_wait_sender' },
  )
  // Never on expiresAt: a record must expire through its own transition, with its draft kept.
  await computerWaits().createIndex(
    { purgeAt: 1 },
    { name: 'computer_wait_purge', expireAfterSeconds: 0 },
  )
}

export const settled = (now: Date) => ({
  terminalAt: now,
  updatedAt: now,
  purgeAt: new Date(now.getTime() + COMPUTER_WAIT_DRAFT_RETENTION_MS),
})

/**
 * Records the sender's consent and the 24-hour deadline, which starts now and never
 * moves. The same intent sent again (a retried request) gets the same record back.
 */
export async function acceptComputerWait(
  args: {
    teamId: string
    sessionId: string
    ownerUserId: string
    actorUserId: string
    intentId: string
    runtimeId: string
    runtimeLabel?: string
    item: PendingUserMessage
  },
  now = new Date(),
): Promise<ComputerWait> {
  const device = parseLocalRuntimeId(args.runtimeId)
  const wait: ComputerWait = {
    _id: randomUUID(),
    teamId: args.teamId,
    sessionId: args.sessionId,
    ownerUserId: args.ownerUserId,
    actorUserId: args.actorUserId,
    intentId: args.intentId,
    messageId: args.item.id,
    runtimeId: args.runtimeId,
    ...(args.runtimeLabel ? { runtimeLabel: args.runtimeLabel } : {}),
    ...(device ? { deviceOwnerUserId: device.userId, deviceId: device.deviceId } : {}),
    status: 'waiting',
    acceptedAt: now,
    expiresAt: new Date(now.getTime() + COMPUTER_WAIT_MAX_MS),
    updatedAt: now,
    attempts: 0,
    item: args.item,
  }

  try {
    await computerWaits().insertOne(wait)

    return wait
  } catch (error) {
    if (!(error instanceof MongoServerError) || error.code !== 11000) throw error
  }
  const existing = await computerWaits().findOne({
    teamId: args.teamId,
    sessionId: args.sessionId,
    $or: [{ actorUserId: args.actorUserId, intentId: args.intentId }, { messageId: args.item.id }],
  })

  if (
    existing?.actorUserId !== args.actorUserId ||
    existing.intentId !== args.intentId ||
    existing.messageId !== args.item.id
  )
    throw new AppError(
      409,
      'computer_wait_intent_conflict',
      'This message was already sent another way. Reload the conversation.',
    )
  if (existing.status !== 'waiting')
    throw new AppError(409, `computer_wait_${existing.status}`, 'This message no longer waits.')

  return existing
}

/** The queue entry's pointer to its record: the record, not the entry, decides whether it runs. */
export function stampComputerWait(
  item: PendingUserMessage,
  wait: Pick<ComputerWait, '_id' | 'expiresAt' | 'runtimeLabel'>,
): PendingUserMessage {
  return {
    ...item,
    computerWait: {
      waitId: wait._id,
      expiresAt: wait.expiresAt.toISOString(),
      ...(wait.runtimeLabel ? { runtimeLabel: wait.runtimeLabel } : {}),
    },
  }
}
