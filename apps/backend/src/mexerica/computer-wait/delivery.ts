// MEP-796: how a held send reaches its turn. The session queue still decides when it runs;
// the record decides whether it may: the gate before a turn starts on it, the outcome when that
// turn ends, the wake when its computer reconnects, and a sweep for everything a lost wake, a
// restart or a missed deadline leaves behind.
import { getConversationBySessionId } from '@/lib/agent/db'
import { enqueuePendingUserMessage } from '@/lib/agent/pending-messages'
import {
  listPendingUserMessages,
  takeLaunched,
  takePendingUserMessages,
} from '@/lib/agent/pending-queue'
import { activeRunForSession } from '@/lib/agent/run-admission'
import { sessionReleased } from '@/lib/agent/session-released'
import { keepUndelivered } from '@/lib/agent/undelivered-send'
import { isShuttingDown } from '@/lib/lifecycle'
import { logError, logEvent } from '@/lib/observability'
import { claimRun } from '@/lib/redis'

import { COMPUTER_WAIT_EXPIRED_REASON, sayComputerWaitUndelivered } from './notice'
import {
  computerWaitsOnDevice,
  overdueComputerWaits,
  staleComputerWaitDispatches,
  waitingComputerWaits,
} from './queries'
import { stampComputerWait } from './store'
import {
  beginComputerWaitDispatch,
  findComputerWait,
  markComputerWaitDispatched,
  reopenComputerWait,
  settleComputerWait,
} from './transitions'

import type { ComputerWait } from './store'
import type { PendingUserMessage } from '@/lib/agent/pending-message-types'

type QueueTarget = { userId: string; teamId?: string; sessionId: string }

const BATCH = 100

const fields = (wait: Pick<ComputerWait, '_id' | 'sessionId'>) => ({
  wait_id: wait._id,
  session_id: wait.sessionId,
})

/**
 * True when a turn may start on `item` now. A held send passes only while it waits and its
 * deadline is ahead; otherwise it leaves the queue here, said once if it expired, and the
 * caller lets the session go so whatever waits behind it runs.
 */
export async function passComputerWaitGate(
  target: QueueTarget,
  item: PendingUserMessage,
): Promise<boolean> {
  const waitId = item.computerWait?.waitId

  if (!waitId || (await beginComputerWaitDispatch(waitId))) return true
  const wait = await findComputerWait(waitId)
  const taken = await takePendingUserMessages(target.userId, target.sessionId, [item])

  logEvent('info', 'agent.computer_wait.gate_closed', {
    wait_id: waitId,
    session_id: target.sessionId,
    status: wait?.status ?? 'missing',
  })
  // Cancelled, ran already or failed: nothing more to say. Lapsed or lost: say it once.
  if (taken.length > 0 && (!wait || wait.status === 'waiting' || wait.status === 'dispatching'))
    await keepUndelivered(
      { userId: target.userId, teamId: target.teamId, targetSessionId: target.sessionId },
      item,
      COMPUTER_WAIT_EXPIRED_REASON,
    )

  return false
}

/**
 * The turn that started on a held send ended. One that put it back left it waiting; one that
 * ended cleanly delivered it; one that failed after starting may or may not have reached the
 * agent, so it is never sent again on its own: its sender gets the draft back.
 */
export async function concludeComputerWaitRun(
  item: PendingUserMessage | undefined,
  ok: boolean,
): Promise<void> {
  const waitId = item?.computerWait?.waitId

  if (!waitId) return
  if (ok) await markComputerWaitDispatched(waitId)
  else if (
    await settleComputerWait(waitId, 'failed', 'delivery_uncertain', new Date(), ['dispatching'])
  )
    logEvent('warn', 'agent.computer_wait.delivery_uncertain', { wait_id: waitId })
}

/** A send the queue launched is done with its turn: it leaves the queue, and a held one settles. */
export async function queuedTurnEnded(
  userId: string,
  sessionId: string,
  item: PendingUserMessage,
  ok: boolean,
): Promise<void> {
  await takeLaunched(userId, sessionId, item).catch(() => {})
  await concludeComputerWaitRun(item, ok).catch((error: unknown) => {
    logError('agent.computer_wait.conclude_failed', error, { session_id: sessionId })
  })
}

/** A computer reconnected: each session holding a send for it looks at its queue again. */
export async function wakeComputerWaits(deviceOwnerUserId: string, deviceId: string) {
  try {
    const waits = await computerWaitsOnDevice(deviceOwnerUserId, deviceId)
    const sessions = new Set<string>()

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
  return (await listPendingUserMessages(wait.ownerUserId, wait.sessionId)).find(
    (message) => message.id === wait.messageId,
  )
}

const targetOf = (wait: ComputerWait) => ({
  userId: wait.ownerUserId,
  teamId: wait.teamId,
  targetSessionId: wait.sessionId,
})

/**
 * Past its deadline while still waiting: settled as expired first, so whatever else holds it
 * (a queue retry, a reconnect) finds it closed; then off the queue and said once, its draft kept.
 */
async function expireOverdue(wait: ComputerWait, now: Date) {
  if (!(await settleComputerWait(wait._id, 'expired', 'computer_wait_deadline', now))) return
  const queued = await queuedCopy(wait)

  if (queued) await takePendingUserMessages(wait.ownerUserId, wait.sessionId, [queued])
  await sayComputerWaitUndelivered(
    targetOf(wait),
    { waitId: wait._id, messageId: wait.messageId },
    true,
  )
  sessionReleased(wait.ownerUserId, wait.sessionId)
}

/**
 * A start that neither handed the send over nor put it back in time, as after a restart mid-start.
 * Still queued, it never left: it waits again. Gone from the queue with no turn running, it may
 * have reached the agent: it is not sent again on its own.
 */
async function recoverStaleDispatch(wait: ComputerWait) {
  if (await activeRunForSession(wait.ownerUserId, wait.sessionId)) return
  if (await queuedCopy(wait)) {
    await reopenComputerWait(wait._id)
    logEvent('info', 'agent.computer_wait.claim_recovered', fields(wait))
    sessionReleased(wait.ownerUserId, wait.sessionId)

    return
  }
  if (
    await settleComputerWait(wait._id, 'failed', 'delivery_uncertain', new Date(), ['dispatching'])
  )
    logEvent('warn', 'agent.computer_wait.delivery_uncertain', fields(wait))
}

/**
 * A waiting send whose queue lost it (an in-memory queue after a restart, a flushed Redis)
 * goes back in it, from the record. The record is read again after the queue, so a send
 * that a turn has just taken (the gate marks it first) is never put back.
 */
async function restoreLost(wait: ComputerWait, now: Date) {
  if (!wait.item || (await queuedCopy(wait))) return
  const current = await findComputerWait(wait._id)

  if (current?.status !== 'waiting' || current.expiresAt <= now) return
  const conversation = await getConversationBySessionId(wait.sessionId)

  if (conversation?.userId !== wait.ownerUserId || conversation.teamId !== wait.teamId) {
    await settleComputerWait(wait._id, 'failed', 'conversation_gone', now)

    return
  }
  if (
    await enqueuePendingUserMessage(
      wait.ownerUserId,
      wait.sessionId,
      stampComputerWait(wait.item, wait),
    )
  ) {
    logEvent('warn', 'agent.computer_wait.queue_repaired', fields(wait))
    sessionReleased(wait.ownerUserId, wait.sessionId, false)
  }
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
  await each(await overdueComputerWaits(now, BATCH), (wait) => expireOverdue(wait, now))
  await each(await staleComputerWaitDispatches(now, BATCH), recoverStaleDispatch)
  await each(await waitingComputerWaits(now, BATCH), (wait) => restoreLost(wait, now))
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

  return () => {
    clearInterval(timer)
  }
}
