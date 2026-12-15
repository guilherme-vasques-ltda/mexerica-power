// MEP-796: the reads that find held sends: due, stuck, lost, on a computer, or recoverable.
import { isLocalRuntimeId } from '@/lib/agent/devices/local-runtime/address'
import { listPendingUserMessages } from '@/lib/agent/pending-queue'

import { ATTACHMENT_REFRESH_MS, releaseAttachments } from './attachments'
import { COMPUTER_WAIT_STALE_DISPATCH_MS, RECOVERABLE, computerWaits } from './store'

import type { ComputerWait } from './store'
import type { PendingUserMessage } from '@/lib/agent/pending-message-types'

/** Waiting sends whose deadline passed, oldest first. */
export async function overdueComputerWaits(now: Date, limit: number): Promise<ComputerWait[]> {
  return await computerWaits()
    .find({ status: 'waiting', expiresAt: { $lte: now } })
    .sort({ expiresAt: 1 })
    .limit(limit)
    .toArray()
}

/** Starts that neither handed the send over nor put it back in time, or are due a receipt. */
export async function staleComputerWaitDispatches(now: Date, limit: number) {
  return await computerWaits()
    .find({
      status: 'dispatching',
      $or: [
        { reconcileAfter: { $lte: now } },
        {
          reconcileAfter: { $exists: false },
          dispatchStartedAt: { $lte: new Date(now.getTime() - COMPUTER_WAIT_STALE_DISPATCH_MS) },
        },
      ],
    })
    .limit(limit)
    .toArray()
}

/** Held sends whose files the bucket rule would reach before they are done with them. */
export async function retainedAttachmentsDue(now: Date, limit: number) {
  return await computerWaits()
    .find({
      'attachments.0': { $exists: true },
      item: { $exists: true },
      status: { $in: ['waiting', 'dispatching', ...RECOVERABLE] },
      $or: [
        { attachmentsRefreshedAt: { $exists: false } },
        { attachmentsRefreshedAt: { $lte: new Date(now.getTime() - ATTACHMENT_REFRESH_MS) } },
      ],
    })
    .limit(limit)
    .toArray()
}

/** Sends still waiting, soonest deadline first. */
export async function waitingComputerWaits(now: Date, limit: number): Promise<ComputerWait[]> {
  return await computerWaits()
    .find({ status: 'waiting', expiresAt: { $gt: now } })
    .sort({ lastQueueCheckAt: 1, expiresAt: 1 })
    .limit(limit)
    .toArray()
}

/** The sessions with a send waiting for this computer. */
export async function computerWaitsOnDevice(
  deviceOwnerUserId: string,
  deviceId: string,
): Promise<Pick<ComputerWait, '_id' | 'ownerUserId' | 'sessionId' | 'status'>[]> {
  return await computerWaits()
    .find(
      { deviceOwnerUserId, deviceId, status: { $in: ['waiting', 'dispatching'] } },
      { projection: { ownerUserId: 1, sessionId: 1, status: 1 } },
    )
    .limit(500)
    .toArray()
}

/** The sender's sends here that did not run and can still become a draft, or are being checked. */
export async function recoverableComputerWaits(
  scope: { teamId: string; sessionId: string; actorUserId: string },
  now = new Date(),
): Promise<ComputerWait[]> {
  return await computerWaits()
    .find({
      ...scope,
      item: { $exists: true },
      draftDismissedAt: { $exists: false },
      $or: [
        { status: { $in: [...RECOVERABLE] }, purgeAt: { $gt: now } },
        // Its runtime is being asked whether it ran (receipts.ts): shown, never recoverable yet.
        { status: 'dispatching', reconcileAfter: { $exists: true } },
      ],
    })
    .sort({ terminalAt: -1 })
    .limit(20)
    .toArray()
}

/** The sender's own record that did not run, with its message, for a draft. */
export async function recoverableComputerWait(
  scope: { teamId: string; sessionId: string; actorUserId: string },
  waitId: string,
): Promise<ComputerWait | null> {
  return await computerWaits().findOne({
    ...scope,
    _id: waitId,
    status: { $in: [...RECOVERABLE] },
    item: { $exists: true },
    purgeAt: { $gt: new Date() },
  })
}

/** The sender discards the draft: the message copy goes, the outcome stays until purged. */
export async function dismissComputerWaitDraft(
  scope: { teamId: string; sessionId: string; actorUserId: string },
  waitId: string,
  now = new Date(),
): Promise<boolean> {
  const dismissed = await computerWaits().findOneAndUpdate(
    { ...scope, _id: waitId, status: { $in: [...RECOVERABLE] } },
    { $set: { draftDismissedAt: now, updatedAt: now }, $unset: { item: '' } },
  )

  if (dismissed) await releaseAttachments(dismissed, now)

  return Boolean(dismissed)
}

/**
 * The earliest held send this session has not resolved: waiting, or started without a known
 * outcome. Its record is the barrier, whatever any queue still lists (MEP-796 §8.2).
 */
export async function computerWaitBarrier(ownerUserId: string, sessionId: string) {
  return await computerWaits().findOne(
    {
      ownerUserId,
      sessionId,
      $or: [
        { status: 'waiting', expiresAt: { $gt: new Date() } },
        { status: 'dispatching', reconcileAfter: { $exists: true } },
      ],
    },
    {
      sort: { queueSequence: 1, acceptedAt: 1, _id: 1 },
      projection: { _id: 1, queueSequence: 1, 'item.receivedAt': 1 },
    },
  )
}

/** Whether `entry` was admitted before the held send `barrier`, so it may run first. */
function admittedBefore(
  entry: PendingUserMessage,
  barrier: { queueSequence?: number; receivedAt?: string },
): boolean {
  if (typeof barrier.queueSequence === 'number' && typeof entry.queueSequence === 'number')
    return entry.queueSequence < barrier.queueSequence
  // Unsequenced entries predate sequencing; a legacy record falls back to arrival time.
  if (typeof entry.queueSequence !== 'number') return true

  return Boolean(barrier.receivedAt && entry.receivedAt < barrier.receivedAt)
}

/**
 * The part of the queue that may run while the earliest unresolved held send is missing from
 * it (a lost Redis entry, an in-memory queue after a restart, a lost acknowledgement under
 * reconciliation): only what was admitted before it. The sweep puts it back in its place.
 */
export async function beforeMissingComputerWait(
  ownerUserId: string,
  sessionId: string,
  queue: PendingUserMessage[],
): Promise<PendingUserMessage[]> {
  const barrier = await computerWaitBarrier(ownerUserId, sessionId)

  if (!barrier || queue.some((entry) => entry.computerWait?.waitId === barrier._id)) return queue
  const at = { queueSequence: barrier.queueSequence, receivedAt: barrier.item?.receivedAt }
  const firstLater = queue.findIndex((entry) => !admittedBefore(entry, at))

  return firstLater < 0 ? queue : queue.slice(0, firstLater)
}

/** The queue a session's next turn starts from: only a conversation on a computer holds sends. */
export async function runnableQueue(ownerUserId: string, sessionId: string, runtimeId?: string) {
  const queue = await listPendingUserMessages(ownerUserId, sessionId)

  return isLocalRuntimeId(runtimeId)
    ? await beforeMissingComputerWait(ownerUserId, sessionId, queue)
    : queue
}

/** Whether this message became a held send (promotion.ts): its ordinary copy must not run. */
export async function heldMessageExists(teamId: string, sessionId: string, messageId: string) {
  return Boolean(
    await computerWaits().findOne({ teamId, sessionId, messageId }, { projection: { _id: 1 } }),
  )
}

/**
 * Retire expired payloads while retaining their terminal intent IDs and digests. Returns the
 * records whose payload went, so their files are released too.
 */
export async function purgeComputerWaitPayloads(now: Date, limit: number) {
  const due = { purgeAt: { $lte: now }, item: { $exists: true } }
  const waits = await computerWaits()
    .find(due, { projection: { item: 0 } })
    .sort({ purgeAt: 1 })
    .limit(limit)
    .toArray()

  if (waits.length > 0)
    await computerWaits().updateMany(
      { ...due, _id: { $in: waits.map((wait) => wait._id) } },
      { $unset: { item: '' } },
    )

  return waits
}
