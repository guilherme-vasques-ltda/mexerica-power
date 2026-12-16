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
  const barrier = await computerWaitBarrier(ownerUserId, sessionId)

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
