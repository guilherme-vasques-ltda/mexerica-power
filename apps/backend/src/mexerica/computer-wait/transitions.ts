// MEP-796: each step of a held send's record, taken only from the state it may follow.
import { randomUUID } from 'node:crypto'

import { releaseAttachments } from './attachments'
import { COMPUTER_WAIT_RECHECK_MS, computerWaits, settled } from './store'

import type { ComputerWait, ComputerWaitStatus } from './store'
import type { PendingUserMessage } from '@/lib/agent/pending-message-types'

/**
 * The gate right before a turn starts on a held send: it passes only before the deadline
 * and while nobody cancelled it. A send put back after a refused start passes again.
 */
export async function beginComputerWaitDispatch(
  waitId: string,
  now = new Date(),
): Promise<ComputerWait | null> {
  return await computerWaits().findOneAndUpdate(
    { _id: waitId, status: 'waiting', expiresAt: { $gt: now } },
    {
      // A fresh delivery id per attempt: one the runtime was told is unsent stays revoked.
      $set: {
        status: 'dispatching',
        dispatchStartedAt: now,
        updatedAt: now,
        deliveryId: randomUUID(),
      },
      $unset: { reconcileAfter: '' },
      $inc: { attempts: 1 },
    },
    { returnDocument: 'after' },
  )
}

/** A held send put back in the queue retries no sooner than this, unless its computer reconnects. */
export function computerWaitRecheckAt(
  wait: NonNullable<PendingUserMessage['computerWait']>,
  now = Date.now(),
): string {
  return new Date(
    Math.min(now + COMPUTER_WAIT_RECHECK_MS, Date.parse(wait.expiresAt)),
  ).toISOString()
}

/** The agent took the send: the message is in the conversation now, so its copy here goes. */
export async function markComputerWaitDispatched(
  waitId: string,
  now = new Date(),
  persist?: () => Promise<void>,
): Promise<void> {
  const claimed = await computerWaits().findOneAndUpdate(
    { _id: waitId, status: 'dispatching' },
    {
      $set: { status: 'dispatched', ...settled(now) },
      $unset: { dispatchStartedAt: '', reconcileAfter: '' },
    },
  )

  if (!claimed) return
  await persist?.()
  await computerWaits().updateOne({ _id: waitId, status: 'dispatched' }, { $unset: { item: '' } })
  // The runtime fetched its files with fresh links; the store keeps them no longer than usual.
  await releaseAttachments(claimed, now)
}

/** The attempt's acknowledgement was lost: ask the runtime about it before anything else. */
export async function markDeliveryUnconfirmed(
  waitId: string,
  now = new Date(),
  after = now,
): Promise<boolean> {
  const marked = await computerWaits().updateOne(
    { _id: waitId, status: 'dispatching' },
    { $set: { reconcileAfter: after, updatedAt: now } },
  )

  return marked.matchedCount > 0
}

/**
 * The runtime answered that this attempt never ran and never will: the send waits again under
 * its original deadline, or expires if that passed. Only the attempt asked about moves.
 */
export async function revertUnsentDispatch(
  waitId: string,
  deliveryId: string,
  now = new Date(),
): Promise<ComputerWait | null> {
  return await computerWaits().findOneAndUpdate(
    { _id: waitId, status: 'dispatching', deliveryId, expiresAt: { $gt: now } },
    {
      $set: { status: 'waiting', updatedAt: now },
      $unset: { dispatchStartedAt: '', reconcileAfter: '', deliveryId: '' },
    },
    { returnDocument: 'after' },
  )
}

/** Moves a record that has not run to a final state; null when another outcome came first. */
export async function settleComputerWait(
  waitId: string,
  status: 'expired' | 'failed' | 'cancelled',
  reason: string,
  now = new Date(),
  from: readonly ComputerWaitStatus[] = ['waiting'],
): Promise<ComputerWait | null> {
  return await computerWaits().findOneAndUpdate(
    {
      _id: waitId,
      status: { $in: [...from] },
      // Only a deadline that passed expires a send; only one still ahead can be cancelled.
      ...(status === 'expired' ? { expiresAt: { $lte: now } } : {}),
      ...(status === 'cancelled' ? { expiresAt: { $gt: now } } : {}),
    },
    {
      $set: { status, terminalReason: reason, ...settled(now) },
      $unset: { dispatchStartedAt: '', reconcileAfter: '' },
    },
    { returnDocument: 'after' },
  )
}

export type CancelOutcome = 'cancelled' | 'started' | 'expired' | 'gone'

/**
 * The sender takes back a send still waiting. Once a turn started on it, it is the
 * running turn's to stop; once its deadline passed, it is already expired.
 */
export async function cancelComputerWait(
  waitId: string,
  actorUserId: string,
  now = new Date(),
): Promise<CancelOutcome> {
  const cancelled = await computerWaits().findOneAndUpdate(
    { _id: waitId, actorUserId, status: 'waiting', expiresAt: { $gt: now } },
    { $set: { status: 'cancelled', terminalReason: 'sender_cancelled', ...settled(now) } },
  )

  if (cancelled) return 'cancelled'
  const current = await computerWaits().findOne({ _id: waitId, actorUserId })

  if (!current) return 'gone'
  if (current.status === 'cancelled') return 'cancelled'
  if (current.status === 'dispatching' || current.status === 'dispatched') return 'started'
  if (current.status === 'waiting' || current.status === 'expired') return 'expired'

  return 'gone'
}

export async function findComputerWait(waitId: string): Promise<ComputerWait | null> {
  return await computerWaits().findOne({ _id: waitId })
}
