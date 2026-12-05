// Stop, as Mexerica runs it (MEP-162): what waits is paused, never dropped,
// until a person resumes the queue or sends again.
import { config } from '@/config'
import { listPendingUserMessages } from '@/lib/agent/pending-queue'

import { inTranscript, PERSON_SOURCES, tryRedis } from './message-queue-store'

import type { QueueOwner } from './message-queue-store'
import type { PendingUserMessage } from '@/lib/agent/pending-message-types'

const PAUSE_TTL_SECONDS = 30 * 24 * 60 * 60

/** What Stop paused: the messages waiting then, and when. */
export type QueuePause = { at: string; ids: string[] }

const pauseKey = (queue: QueueOwner) => `mexerica:queue-paused:${queue.userId}:${queue.sessionId}`
const localPauses = new Map<string, QueuePause>()

function parsePause(raw: unknown): QueuePause | null {
  if (typeof raw !== 'string') return null
  try {
    const value = JSON.parse(raw) as QueuePause

    return typeof value?.at === 'string' && Array.isArray(value.ids) ? value : null
  } catch {
    return null
  }
}

async function readPause(queue: QueueOwner): Promise<QueuePause | null> {
  if (!config.redis.enabled) return localPauses.get(pauseKey(queue)) ?? null

  return parsePause(await tryRedis((c) => c.get(pauseKey(queue))))
}

export async function clearQueuePause(queue: QueueOwner): Promise<void> {
  localPauses.delete(pauseKey(queue))
  if (config.redis.enabled) await tryRedis((c) => c.del(pauseKey(queue)))
}

/** Stop pauses what waits now. False when nothing waits or the pause could not be kept. */
export async function pauseQueue(queue: QueueOwner, now = new Date()): Promise<boolean> {
  const waiting = (await listPendingUserMessages(queue.userId, queue.sessionId)).filter(
    inTranscript,
  )

  if (waiting.length === 0) return false
  const pause: QueuePause = { at: now.toISOString(), ids: waiting.map((message) => message.id) }

  if (!config.redis.enabled) {
    localPauses.set(pauseKey(queue), pause)

    return true
  }

  return (
    (await tryRedis((c) =>
      c.set(pauseKey(queue), JSON.stringify(pause), 'EX', PAUSE_TTL_SECONDS),
    )) === 'OK'
  )
}

/**
 * Whether a pause still holds this queue: some message it paused still waits,
 * and no person has sent a message since. Sending again resumes the queue.
 */
export function pauseHolds(pause: QueuePause | null, queue: PendingUserMessage[]): boolean {
  if (!pause) return false
  const paused = new Set(pause.ids)
  const at = Date.parse(pause.at)

  return (
    queue.some((message) => paused.has(message.id)) &&
    !queue.some(
      (message) => PERSON_SOURCES.has(message.source) && Date.parse(message.receivedAt) > at,
    )
  )
}

/** Whether Stop's pause holds the queue; a pause that no longer holds is cleared. */
export async function queuePaused(queue: QueueOwner): Promise<boolean> {
  const pause = await readPause(queue)

  if (!pause) return false
  const held = pauseHolds(pause, await listPendingUserMessages(queue.userId, queue.sessionId))

  if (!held) await clearQueuePause(queue)

  return held
}

/** For the queue starter: inert unless the queue-first flag is on, so nothing changes without it. */
export async function queueHeldByPause(userId: string, sessionId: string): Promise<boolean> {
  return config.mexericaMessageQueue.queueFirst && (await queuePaused({ userId, sessionId }))
}
