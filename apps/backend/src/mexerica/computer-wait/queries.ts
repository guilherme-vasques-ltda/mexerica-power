import { replacePendingEntry } from '@/lib/agent/pending-replace'
import { AppError } from '@/lib/errors'
// MEP-796: the reads that find held sends: due, stuck, lost, on a computer, or recoverable.

import { ATTACHMENT_REFRESH_MS, releaseAttachments, verifyRetainedAttachments } from './attachments'
import { restorePromotedItem } from './rules'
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
    {
      $set: { draftDismissedAt: now, updatedAt: now },
      $unset: { item: '', promotionOriginal: '', originalItem: '' },
    },
  )

  if (dismissed) await releaseAttachments(dismissed, now)

  return Boolean(dismissed)
}

/** Whether this message became a held send (promotion.ts): its ordinary copy must not run. */
export async function heldMessageExists(teamId: string, sessionId: string, messageId: string) {
  return Boolean(
    await computerWaits().findOne(
      {
        teamId,
        sessionId,
        messageId,
        terminalReason: { $ne: 'promotion_conflict' },
        promotionPending: { $ne: true },
      },
      { projection: { _id: 1 } },
    ),
  )
}

/**
 * Retire expired payloads while retaining their terminal intent IDs and digests. Returns the
 * records whose payload went, so their files are released too.
 */
export async function purgeComputerWaitPayloads(now: Date, limit: number) {
  const due = {
    purgeAt: { $lte: now },
    $or: [
      { item: { $exists: true } },
      { promotionOriginal: { $exists: true } },
      { originalItem: { $exists: true } },
    ],
  }
  const waits = await computerWaits()
    .find(due, { projection: { item: 0, promotionOriginal: 0, originalItem: 0 } })
    .sort({ purgeAt: 1 })
    .limit(limit)
    .toArray()

  if (waits.length > 0)
    await computerWaits().updateMany(
      { ...due, _id: { $in: waits.map((wait) => wait._id) } },
      { $unset: { item: '', promotionOriginal: '', originalItem: '' } },
    )

  return waits
}

export async function recoverAbandonedComputerWait(
  target: { teamId?: string; sessionId: string; userId: string },
  item: PendingUserMessage,
): Promise<'none' | 'recovered' | 'pending'> {
  const waitId = item.computerWait?.waitId

  if (!waitId || !target.teamId) return 'none'
  const wait = await computerWaits().findOne({
    _id: waitId,
    teamId: target.teamId,
    sessionId: target.sessionId,
    ownerUserId: target.userId,
    messageId: item.id,
    status: 'failed',
    terminalReason: 'promotion_conflict',
    item: { $exists: true },
  })

  const targetItem = wait ? restorePromotedItem(wait) : undefined

  if (!wait || !targetItem) return 'none'
  if (!(await replacePendingEntry(target.userId, target.sessionId, item, targetItem)))
    return 'pending'
  await computerWaits().updateOne(
    { _id: wait._id },
    { $unset: { item: '', promotionOriginal: '', originalItem: '' } },
  )

  return 'recovered'
}

export async function queuedComputerWaitInput(
  item: PendingUserMessage,
  target: { teamId: string; sessionId: string; runtimeId?: string; userId: string },
  actorUserId: string,
) {
  const waitId = item.computerWait?.waitId

  if (!waitId) return undefined
  const recovery = await recoverAbandonedComputerWait(target, item)

  if (recovery === 'pending') {
    throw new AppError(
      409,
      'computer_wait_conflict_pending',
      'This queued message is restoring its copy',
    )
  }
  if (recovery === 'recovered') {
    throw new AppError(409, 'computer_wait_closed', 'This message no longer waits')
  }
  const wait = await computerWaits().findOne({
    _id: waitId,
    teamId: target.teamId,
    sessionId: target.sessionId,
    ownerUserId: target.userId,
    actorUserId,
    messageId: item.id,
    status: 'waiting',
  })

  if (!wait || !wait.item?.chat)
    throw new AppError(409, 'computer_wait_closed', 'This message no longer waits')
  if (wait.runtimeId !== target.runtimeId)
    throw new AppError(409, 'computer_wait_target_changed', 'The target computer has changed')

  await verifyRetainedAttachments(wait)

  return wait.item.chat
}

export async function unnotifiedExpiredWaits(limit: number) {
  return await computerWaits()
    .find({ status: 'expired', noticedAt: { $exists: false } })
    .limit(limit)
    .toArray()
}
