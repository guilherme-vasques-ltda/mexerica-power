import { agentTriggers } from '@/lib/agent/trigger-db'
import { logError } from '@/lib/observability'

import type { Waiting } from './reserve-policy'
import type { Queue } from 'bullmq'

export const RESUME_RESERVE_JOB = 'resume-reserve'
export const reserveRetryMs = 60_000

export const logRecoveryError = (error: unknown) => logError('agent.reserve.recovery_failed', error)

export async function enqueueResume(
  queue: Queue,
  reserveId: string,
  wait: Waiting,
  delay: number,
  retry?: number,
) {
  const id = `reserve-${reserveId}-${wait.slot.getTime()}-${wait.revision}`

  await queue.add(
    RESUME_RESERVE_JOB,
    // Older workers do not handle this job and must not find a regular cron trigger.
    { reserveId, resumeSlot: wait.slot.getTime() },
    {
      jobId: retry === undefined ? id : `${id}-${retry}`,
      delay,
      removeOnComplete: 100,
      removeOnFail: 100,
    },
  )
}

/** The row is the durable reminder. A job lost during rolling upgrades can be sent again. */
export async function recoverReservedFires(queue: Queue, now = new Date()) {
  const due = agentTriggers()
    .find({
      'reserveWait.until': { $lte: now },
      $or: [
        { 'reserveWait.retryAt': { $exists: false } },
        { 'reserveWait.retryAt': { $lte: now } },
      ],
    })
    .sort({ 'reserveWait.until': 1 })
    .limit(100)

  for await (const trigger of due) {
    if (!trigger._id || !trigger.reserveWait) continue
    await enqueueResume(
      queue,
      trigger._id.toHexString(),
      trigger.reserveWait,
      0,
      Math.floor(now.getTime() / reserveRetryMs),
    ).catch(logRecoveryError)
  }
}

// Run on every updated worker, independently of queue jobs an older worker may consume.
export function startReserveRecovery(queue: Queue): () => void {
  let busy = false
  const recover = () => {
    if (busy) return
    busy = true
    void recoverReservedFires(queue)
      .catch(logRecoveryError)
      .finally(() => {
        busy = false
      })
  }
  const timer = setInterval(recover, reserveRetryMs)

  timer.unref()
  recover()

  return () => clearInterval(timer)
}
