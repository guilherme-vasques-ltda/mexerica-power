import { computerWaits } from './store'

import type { PendingUserMessage } from '@/lib/agent/pending-message-types'

/**
 * The earliest held send this session has not resolved: waiting, or started without a known
 * outcome. Its record is the barrier, whatever any queue still lists (MEP-796 §8.2).
 */
export async function computerWaitBarrier(ownerUserId: string, sessionId: string) {
  return await computerWaits().findOne(
    {
      ownerUserId,
      sessionId,
      status: { $in: ['waiting', 'dispatching'] },
    },
    {
      sort: { queueSequence: 1, acceptedAt: 1, _id: 1 },
      projection: { _id: 1, status: 1, queueSequence: 1, 'item.receivedAt': 1 },
    },
  )
}

/** Whether `entry` was admitted before the held send `barrier`, so it may run first. */
function admittedBefore(
  entry: PendingUserMessage,
  barrier: { queueSequence?: number; receivedAt?: string },
  aheadOfPresentBarrier: boolean,
): boolean {
  if (typeof barrier.queueSequence === 'number' && typeof entry.queueSequence === 'number')
    return entry.queueSequence < barrier.queueSequence
  if (aheadOfPresentBarrier && (!barrier.receivedAt || entry.receivedAt <= barrier.receivedAt))
    return true

  // Channel entries can still arrive without a sequence.
  return Boolean(barrier.receivedAt && entry.receivedAt < barrier.receivedAt)
}

export type ComputerWaitBarrier = Awaited<ReturnType<typeof computerWaitBarrier>>

/** Filters `queue` up to (and including, when waiting or actively claimed here) `barrier`. */
export function filterBeforeComputerWait(
  queue: PendingUserMessage[],
  barrier: ComputerWaitBarrier,
  dispatchingWaitId?: string,
): PendingUserMessage[] {
  if (!barrier) return queue
  const ownRef = queue.find((entry) => entry.computerWait?.waitId === barrier._id)
  const ownIndex = ownRef ? queue.indexOf(ownRef) : -1
  const at = { queueSequence: barrier.queueSequence, receivedAt: barrier.item?.receivedAt }
  const earlier = queue.filter(
    (entry, index) =>
      entry !== ownRef && admittedBefore(entry, at, ownIndex !== -1 && index < ownIndex),
  )

  return (barrier.status === 'waiting' || barrier._id === dispatchingWaitId) && ownRef
    ? [...earlier, ownRef]
    : earlier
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
  dispatchingWaitId?: string,
): Promise<PendingUserMessage[]> {
  return filterBeforeComputerWait(
    queue,
    await computerWaitBarrier(ownerUserId, sessionId),
    dispatchingWaitId,
  )
}

type QueueSnapshot = { raw: PendingUserMessage[]; epochs: Map<string, number> | null }

const sameEpochMap = (a: Map<string, number>, b: Map<string, number>) =>
  a.size === b.size && [...a.entries()].every(([id, epoch]) => b.get(id) === epoch)

const sameQueueOrder = (a: readonly PendingUserMessage[], b: readonly PendingUserMessage[]) =>
  a.length === b.length &&
  a.every(
    (item, i) =>
      item.id === b[i]?.id &&
      (item.computerWait?.waitId ?? '') === (b[i]?.computerWait?.waitId ?? '') &&
      item.queueSequence === b[i]?.queueSequence &&
      item.receivedAt === b[i]?.receivedAt,
  )

/**
 * Re-reads queue+epochs across the Mongo barrier lookup until they agree or fails closed on active
 * claim. `blocked` when the held send keeps some of the queue back.
 */
export async function stabilizeBeforeComputerWait(
  ownerUserId: string,
  sessionId: string,
  readSnapshot: () => Promise<QueueSnapshot>,
  dispatchingWaitId?: string,
): Promise<{ queue: PendingUserMessage[]; epochs: Map<string, number> | null; blocked?: true }> {
  let current = await readSnapshot()

  for (let attempt = 0; attempt < 4; attempt++) {
    const barrier = await computerWaitBarrier(ownerUserId, sessionId)
    const after = await readSnapshot()

    if (
      current.epochs !== null &&
      after.epochs !== null &&
      sameEpochMap(current.epochs, after.epochs) &&
      sameQueueOrder(current.raw, after.raw)
    ) {
      const queue = filterBeforeComputerWait(after.raw, barrier, dispatchingWaitId)
      const blocked = Boolean(barrier && queue.length < after.raw.length)

      return { queue, epochs: after.epochs, ...(blocked ? { blocked: true as const } : {}) }
    }
    current = after
  }

  return { queue: [], epochs: null }
}
