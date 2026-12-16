// MEP-796: how a held send reaches its turn. The session queue still decides when it runs;
// the record decides whether it may: the gate before a turn starts on it, the outcome when that
// turn ends, the wake when its computer reconnects, and a sweep for everything a lost wake, a
// restart or a missed deadline leaves behind.
import { getConversationBySessionId } from '@/lib/agent/db'
import { enqueuePendingUserMessage, removePendingUserMessage } from '@/lib/agent/pending-messages'
import { readPendingUserMessages, takeLaunched } from '@/lib/agent/pending-queue'
import { replacePendingEntry } from '@/lib/agent/pending-replace'
import { sessionReleased } from '@/lib/agent/session-released'
import { isShuttingDown } from '@/lib/lifecycle'
import { logError, logEvent } from '@/lib/observability'
import { claimRun } from '@/lib/redis'

import { refreshAttachments, releaseAttachments } from './attachments'
import { publishComputerWaitExpiry } from './notice'
import { abandonPromotion, reorderFenced, rollbackRepaired } from './promotion-guards'
import {
  isStalePendingPromotion,
  rollbackFenced,
  settleRepairedPromotion,
  settleStrandedPendingPromotion,
} from './reorder-fence'
import {
  computerWaitsOnDevice,
  overdueComputerWaits,
  purgeComputerWaitPayloads,
  retainedAttachmentsDue,
  staleComputerWaitDispatches,
  unnotifiedExpiredWaits,
  waitingComputerWaits,
} from './queries'
import { reconcileQuietly } from './receipts'
import { computerWaits, stampComputerWait } from './store'
import { findComputerWait, settleComputerWait } from './transitions'

import type { ComputerWait } from './store'
import type { PendingUserMessage } from '@/lib/agent/pending-message-types'

const BATCH = 100

const fields = (w: Pick<ComputerWait, '_id' | 'sessionId'>) => ({
  wait_id: w._id,
  session_id: w.sessionId,
})

/** Complete a queued attempt with no runtime acknowledgement. */
async function concludeComputerWaitRun(
  item: PendingUserMessage,
  userId: string,
  sessionId: string,
  prefetched?: ComputerWait | null,
) {
  const waitId = item.computerWait?.waitId

  if (!waitId) return
  const wait = prefetched === undefined ? await findComputerWait(waitId) : prefetched

  // Started without an acknowledgement: the runtime answers for that attempt (receipts.ts).
  if (wait?.status === 'dispatching') {
    await reconcileQuietly(waitId, true)

    return
  }
  if (wait?.status === 'waiting' && (await queuedCopy(wait)) === undefined) {
    const now = new Date()
    const expired = wait.expiresAt <= now

    await settleComputerWait(
      waitId,
      expired ? 'expired' : 'failed',
      expired ? 'computer_wait_deadline' : 'dispatch_failed',
      now,
    )
  }
  if (wait)
    logEvent('info', 'agent.computer_wait.attempt_ended', {
      wait_id: waitId,
      user_id: userId,
      session_id: sessionId,
    })
}

/** A send the queue launched is done with its turn: it leaves the queue, and a held one settles. */
export async function queuedTurnEnded(
  userId: string,
  sessionId: string,
  item: PendingUserMessage,
): Promise<void> {
  const waitId = item.computerWait?.waitId
  const wait = waitId ? await findComputerWait(waitId).catch(() => null) : undefined

  // Never drop a held wait that never left 'waiting' (e.g. pre-dispatch refusal or overtake).
  if (wait?.status !== 'waiting') await takeLaunched(userId, sessionId, item).catch(() => {})
  await concludeComputerWaitRun(item, userId, sessionId, wait).catch((error: unknown) => {
    logError('agent.computer_wait.conclude_failed', error, { session_id: sessionId })
  })
}

/** A computer reconnected: each session holding a send for it looks at its queue again. */
export async function wakeComputerWaits(deviceOwnerUserId: string, deviceId: string) {
  try {
    const waits = await computerWaitsOnDevice(deviceOwnerUserId, deviceId)
    const sessions = new Set<string>()

    // The computer can answer for an attempt whose acknowledgement was lost.
    for (const wait of waits) if (wait.status === 'dispatching') await reconcileQuietly(wait._id)
    for (const wait of waits) {
      const key = `${wait.ownerUserId}:${wait.sessionId}`

      if (sessions.has(key)) continue
      sessions.add(key)
      sessionReleased(wait.ownerUserId, wait.sessionId)
    }
    if (sessions.size > 0)
      logEvent('info', 'agent.computer_wait.reconnect_detected', {
        device_id: deviceId,
        sessions: sessions.size,
      })
  } catch (error) {
    logError('agent.computer_wait.wake_failed', error, { device_id: deviceId })
  }
}

async function queuedCopy(wait: ComputerWait) {
  const queue = await readPendingUserMessages(wait.ownerUserId, wait.sessionId)

  return queue === null ? null : queue.find((message) => message.id === wait.messageId)
}

/**
 * Past its deadline while still waiting: settled as expired first, so whatever else holds it
 * (a queue retry, a reconnect) finds it closed; then off the queue and said once, its draft kept.
 */
async function expireOverdue(wait: ComputerWait, now: Date) {
  const expired = await settleComputerWait(wait._id, 'expired', 'computer_wait_deadline', now)

  if (!expired) return
  await removePendingUserMessage(wait.ownerUserId, wait.sessionId, wait.messageId, wait._id)
  await publishComputerWaitExpiry(expired)
  sessionReleased(wait.ownerUserId, wait.sessionId)
}

/** A start left behind (a restart mid-dispatch, a lost acknowledgement): the runtime answers. */
async function recoverStaleDispatch(wait: ComputerWait) {
  await reconcileQuietly(wait._id)
}

/** Keeps a held send's files in the bucket while it may still run or become a draft. */
async function refreshRetained(wait: ComputerWait, now: Date) {
  await refreshAttachments(wait.teamId, wait.attachments ?? [])
  await computerWaits().updateOne({ _id: wait._id }, { $set: { attachmentsRefreshedAt: now } })
}

/**
 * A waiting send whose queue lost it (an in-memory queue after a restart, a flushed Redis)
 * goes back in it, from the record. The record is read again after the queue, so a send
 * that a turn has just taken (the gate marks it first) is never put back.
 */
async function restoreLost(wait: ComputerWait, now: Date, wallStart = Date.now()) {
  if (!wait.item) return
  const effectiveNow = () => new Date(now.getTime() + Math.max(0, Date.now() - wallStart))
  const copy = await queuedCopy(wait)

  if (copy === null) return
  if (copy?.computerWait) {
    if (copy.computerWait.waitId === wait._id && wait.promotionPending)
      await settleStrandedPendingPromotion(wait._id, effectiveNow())

    return
  }
  const current = await findComputerWait(wait._id)

  if (current?.status !== 'waiting' || !current.item || current.expiresAt <= effectiveNow()) return
  if (current.promotionPending) {
    // An active promotion owns its claim; repair only if stalled > 10s with the original item intact.
    if (effectiveNow().getTime() - current.acceptedAt.getTime() < 10_000) return
    const check = await isStalePendingPromotion(current, copy)

    if (check === 'active') return
    if (check === 'stale') {
      await abandonPromotion(current)

      return
    }
  }
  const conversation = await getConversationBySessionId(wait.sessionId)

  if (conversation?.userId !== wait.ownerUserId || conversation.teamId !== wait.teamId) {
    await settleComputerWait(wait._id, 'failed', 'conversation_gone', now)

    return
  }
  const latest = await findComputerWait(wait._id)
  const beforeNow = effectiveNow()

  if (latest?.status !== 'waiting' || !latest.item || latest.expiresAt <= beforeNow) return
  if (latest.promotionPending && beforeNow.getTime() - latest.acceptedAt.getTime() < 10_000) return
  if (latest.promotionPending && (reorderFenced(latest) || rollbackFenced(latest))) return
  if (
    latest.promoted &&
    copy &&
    (copy.queueSequence !== latest.item.queueSequence || copy.receivedAt !== latest.item.receivedAt)
  ) {
    if (latest.promotionPending) await abandonPromotion(latest)

    return
  }
  const ref = stampComputerWait(latest.item, latest)
  const epochGuard =
    latest.promotionPending && latest.moveEpoch !== undefined
      ? { messageId: wait.messageId, epoch: latest.moveEpoch }
      : undefined
  const repaired = copy
    ? latest.promoted &&
      (await replacePendingEntry(wait.ownerUserId, wait.sessionId, copy, ref, epochGuard))
    : await enqueuePendingUserMessage(wait.ownerUserId, wait.sessionId, ref)

  if (!repaired) {
    if (latest.promotionPending) {
      const latestCopy = await queuedCopy(wait)

      if (latestCopy !== null && (await isStalePendingPromotion(latest, latestCopy)) === 'stale')
        await abandonPromotion(latest)
    }

    return
  }
  const afterWrite = await findComputerWait(wait._id)
  const afterNow = effectiveNow()

  if (
    afterWrite?.status !== 'waiting' ||
    afterWrite.expiresAt <= afterNow ||
    (latest.promotionPending && (reorderFenced(afterWrite) || rollbackFenced(afterWrite)))
  ) {
    await rollbackRepaired(wait, ref, copy, afterNow)

    return
  }
  if (
    latest.promotionPending &&
    !(await settleRepairedPromotion(wait, afterWrite, effectiveNow()))
  ) {
    await rollbackRepaired(wait, ref, copy, effectiveNow())

    return
  }
  logEvent('warn', 'agent.computer_wait.queue_repaired', fields(wait))
  sessionReleased(wait.ownerUserId, wait.sessionId, false)
}

async function each(waits: ComputerWait[], run: (wait: ComputerWait) => Promise<void>) {
  for (const wait of waits) {
    if (isShuttingDown()) return
    await run(wait).catch((error: unknown) => {
      logError('agent.computer_wait.sweep_item_failed', error, fields(wait))
    })
  }
}

/** One pass: deadlines first, then stuck starts, then sends their queue lost. */
export async function sweepComputerWaits(now = new Date()): Promise<void> {
  const wallStart = Date.now()

  await each(await overdueComputerWaits(now, BATCH), (wait) => expireOverdue(wait, now))
  await each(await staleComputerWaitDispatches(now, BATCH), recoverStaleDispatch)
  await each(await retainedAttachmentsDue(now, BATCH), (wait) => refreshRetained(wait, now))
  await each(await unnotifiedExpiredWaits(BATCH), publishComputerWaitExpiry)
  await each(await purgeComputerWaitPayloads(now, BATCH), (wait) => releaseAttachments(wait, now))
  await each(await waitingComputerWaits(now, BATCH), async (wait) => {
    await computerWaits().updateOne({ _id: wait._id }, { $set: { lastQueueCheckAt: now } })
    await restoreLost(wait, now, wallStart)
  })
}

const SWEEP_MS = 30_000

/** Runs the sweep at startup and every 30 seconds, on one replica at a time. */
export function startComputerWaitSweep(): () => void {
  let running = false
  const sweep = async () => {
    if (running || isShuttingDown()) return
    running = true
    try {
      if (await claimRun('mexerica:computer-wait-sweep', SWEEP_MS - 5_000))
        await sweepComputerWaits()
    } catch (error) {
      logError('agent.computer_wait.sweep_failed', error)
    } finally {
      running = false
    }
  }
  const timer = setInterval(() => void sweep(), SWEEP_MS)

  timer.unref()
  void sweep()

  return () => clearInterval(timer)
}
