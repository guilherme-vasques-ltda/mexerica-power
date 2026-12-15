// MEP-796: the reads that find held sends: due, stuck, lost, on a computer, or recoverable.
import { COMPUTER_WAIT_STALE_DISPATCH_MS, RECOVERABLE, computerWaits } from './store'

import type { ComputerWait } from './store'

/** Waiting sends whose deadline passed, oldest first. */
export async function overdueComputerWaits(now: Date, limit: number): Promise<ComputerWait[]> {
  return await computerWaits()
    .find({ status: 'waiting', expiresAt: { $lte: now } })
    .sort({ expiresAt: 1 })
    .limit(limit)
    .toArray()
}

/** Starts that neither handed the send over nor put it back in time. */
export async function staleComputerWaitDispatches(now: Date, limit: number) {
  return await computerWaits()
    .find({
      status: 'dispatching',
      dispatchStartedAt: { $lte: new Date(now.getTime() - COMPUTER_WAIT_STALE_DISPATCH_MS) },
    })
    .limit(limit)
    .toArray()
}

/** Sends still waiting, soonest deadline first. */
export async function waitingComputerWaits(now: Date, limit: number): Promise<ComputerWait[]> {
  return await computerWaits()
    .find({ status: 'waiting', expiresAt: { $gt: now } })
    .sort({ expiresAt: 1 })
    .limit(limit)
    .toArray()
}

/** The sessions with a send waiting for this computer. */
export async function computerWaitsOnDevice(
  deviceOwnerUserId: string,
  deviceId: string,
): Promise<Pick<ComputerWait, 'ownerUserId' | 'sessionId'>[]> {
  return await computerWaits()
    .find(
      { deviceOwnerUserId, deviceId, status: 'waiting' },
      { projection: { ownerUserId: 1, sessionId: 1 } },
    )
    .limit(500)
    .toArray()
}

/** The sender's sends here that did not run and can still become a draft. */
export async function recoverableComputerWaits(
  scope: { teamId: string; sessionId: string; actorUserId: string },
  now = new Date(),
): Promise<ComputerWait[]> {
  return await computerWaits()
    .find({
      ...scope,
      status: { $in: [...RECOVERABLE] },
      // A cancel puts the text back in the composer at once; only what lapsed is offered later.
      terminalReason: { $ne: 'sender_cancelled' },
      item: { $exists: true },
      draftDismissedAt: { $exists: false },
      purgeAt: { $gt: now },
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
  })
}

/** The sender discards the draft: the message copy goes, the outcome stays until purged. */
export async function dismissComputerWaitDraft(
  scope: { teamId: string; sessionId: string; actorUserId: string },
  waitId: string,
  now = new Date(),
): Promise<boolean> {
  const result = await computerWaits().updateOne(
    { ...scope, _id: waitId, status: { $in: [...RECOVERABLE] } },
    { $set: { draftDismissedAt: now, updatedAt: now }, $unset: { item: '' } },
  )

  return result.matchedCount > 0
}
