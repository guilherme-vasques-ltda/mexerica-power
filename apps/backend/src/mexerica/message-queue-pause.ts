// Stop, as Mexerica runs it (MEP-162): what waits is paused, never dropped,
// until a person resumes the queue or sends again.
import { config } from '@/config'
import { queueHead } from '@/lib/agent/pending-queue'

import { launchKey, localLaunch, mustRedis, readQueueStrict } from './message-queue-redis'
import { inTranscript, PERSON_SOURCES } from './message-queue-store'

import type { QueueOwner } from './message-queue-redis'
import type { PendingUserMessage } from '@/lib/agent/pending-message-types'

const PAUSE_TTL_SECONDS = 30 * 24 * 60 * 60
// The claim's release clears the mark; this only bounds one a crashed replica left.
const LAUNCH_TTL_SECONDS = 15 * 60

/** What Stop paused: the messages waiting then, and when. */
export type QueuePause = { at: string; ids: string[] }

const pauseKey = (queue: QueueOwner) => `mexerica:queue-paused:${queue.userId}:${queue.sessionId}`
const localPauses = new Map<string, string>()

function parsePause(raw: string | null | undefined): QueuePause | null {
  if (!raw) return null
  try {
    const value = JSON.parse(raw) as QueuePause

    return typeof value?.at === 'string' && Array.isArray(value.ids) ? value : null
  } catch {
    return null
  }
}

/** The stored pause as written, to clear it only while it is still that one. Throws when unreadable. */
async function readPauseRaw(queue: QueueOwner): Promise<string | null> {
  if (!config.redis.enabled) return localPauses.get(pauseKey(queue)) ?? null

  return await mustRedis((c) => c.get(pauseKey(queue)))
}

/** Clears the pause only while it is still `raw`: a newer Stop's pause stays. */
async function clearPauseIf(queue: QueueOwner, raw: string): Promise<void> {
  const key = pauseKey(queue)

  if (!config.redis.enabled) {
    if (localPauses.get(key) === raw) localPauses.delete(key)

    return
  }
  await mustRedis((c) =>
    c.eval(
      `if redis.call('GET', KEYS[1]) == ARGV[1] then return redis.call('DEL', KEYS[1]) end return 0`,
      1,
      key,
      raw,
    ),
  )
}

/** Resume: the pause is gone, or a 503 when that cannot be confirmed. */
export async function clearQueuePause(queue: QueueOwner): Promise<void> {
  localPauses.delete(pauseKey(queue))
  if (config.redis.enabled) await mustRedis((c) => c.del(pauseKey(queue)))
}

/** Stop pauses what waits now. False when nothing waits; a 503 when the pause cannot be kept. */
export async function pauseQueue(queue: QueueOwner, now = new Date()): Promise<boolean> {
  const waiting = (await readQueueStrict(queue)).filter(inTranscript)

  if (waiting.length === 0) return false
  const raw = JSON.stringify({
    at: now.toISOString(),
    ids: waiting.map((message) => message.id),
  } satisfies QueuePause)

  if (!config.redis.enabled) localPauses.set(pauseKey(queue), raw)
  else await mustRedis((c) => c.set(pauseKey(queue), raw, 'EX', PAUSE_TTL_SECONDS))

  return true
}

/**
 * Whether a pause still holds this queue: some message it paused still waits,
 * and no person has sent one since. A new send joins the end of the queue, so
 * it is a person's message the pause did not see, after one it paused; a
 * message a stopped turn put back goes to the front instead.
 */
export function pauseHolds(pause: QueuePause | null, queue: PendingUserMessage[]): boolean {
  if (!pause) return false
  const paused = new Set(pause.ids)
  const first = queue.findIndex((message) => paused.has(message.id))

  return (
    first >= 0 &&
    !queue
      .slice(first + 1)
      .some(
        (message) =>
          !paused.has(message.id) && inTranscript(message) && PERSON_SOURCES.has(message.source),
      )
  )
}

/**
 * Whether Stop's pause holds the queue; a pause that no longer holds is cleared.
 * A store that cannot be read throws: in doubt nothing starts and nothing is cleared.
 */
export async function queuePaused(queue: QueueOwner): Promise<boolean> {
  const raw = await readPauseRaw(queue)

  if (!raw) return false
  const held = pauseHolds(parsePause(raw), await readQueueStrict(queue))

  if (!held) await clearPauseIf(queue, raw)

  return held
}

/** For the queue starter: inert unless the queue-first flag is on, so nothing changes without it. */
export async function queueHeldByPause(userId: string, sessionId: string): Promise<boolean> {
  return config.mexericaMessageQueue.queueFirst && (await queuePaused({ userId, sessionId }))
}

/** For the queue listing: with the flag on, a pause that cannot be read is a 503, never "not paused". */
export async function queueShownPaused(userId: string, sessionId: string): Promise<boolean> {
  return await queueHeldByPause(userId, sessionId)
}

/** Lets go of the launch mark while it still names `id`. */
export async function releaseQueuedLaunch(queue: QueueOwner, id: string): Promise<void> {
  const key = launchKey(queue)

  if (!config.redis.enabled) {
    if (localLaunch.get(key) === id) localLaunch.delete(key)

    return
  }
  await mustRedis((c) =>
    c.eval(
      `if redis.call('GET', KEYS[1]) == ARGV[1] then return redis.call('DEL', KEYS[1]) end return 0`,
      1,
      key,
      id,
    ),
  )
}

async function markLaunch(queue: QueueOwner, id: string): Promise<void> {
  if (!config.redis.enabled) {
    localLaunch.set(launchKey(queue), id)

    return
  }
  await mustRedis((c) => c.set(launchKey(queue), id, 'EX', LAUNCH_TTL_SECONDS))
}

/** Marks the head of the queue as the message about to start, until it holds still. */
async function markHead(queue: QueueOwner): Promise<string | undefined> {
  let marked: string | undefined

  for (let tries = 0; tries < 3; tries++) {
    const head = queueHead(await readQueueStrict(queue), queue.userId)[0]

    if (!head || head.id === marked) return head?.id
    await markLaunch(queue, head.id)
    marked = head.id
  }

  return marked
}

/**
 * For the queue starter, right after it claims the session and before it reads
 * the queue. A paused queue lets the session go at once, whatever would run.
 * Otherwise the head is marked as starting for as long as the claim lasts: its
 * sender can no longer edit or move it, so the turn runs it as it was read.
 * The claim's release lets go of the mark first. Inert while every flag is off.
 */
export async function holdQueueForStart(
  userId: string,
  sessionId: string,
  release: () => void,
): Promise<(() => void) | null> {
  const flags = config.mexericaMessageQueue

  if (!(flags.queueFirst || flags.reorder || flags.edit)) return release
  const queue = { userId, sessionId }
  let marked: string | undefined

  try {
    if (flags.queueFirst && (await queuePaused(queue))) {
      release()

      return null
    }
    marked = await markHead(queue)
  } catch (error) {
    release()
    throw error
  }
  if (!marked) return release
  const id = marked

  return () => {
    void releaseQueuedLaunch(queue, id)
      .catch(() => undefined)
      .finally(release)
  }
}
