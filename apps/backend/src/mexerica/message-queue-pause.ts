// Stop, as Mexerica runs it (MEP-162): what waits is paused, never dropped,
// until a person resumes the queue or sends again.
import { config } from '@/config'
import { listPendingUserMessages, queueHead } from '@/lib/agent/pending-queue'

import { launchKey, localLaunch, mustRedis, readQueueStrict } from './message-queue-redis'
import { inTranscript, PERSON_SOURCES } from './message-queue-store'

import type { QueueOwner } from './message-queue-redis'
import type { PendingUserMessage } from '@/lib/agent/pending-message-types'

const PAUSE_TTL_SECONDS = 30 * 24 * 60 * 60
// Long enough for the agent to start answering, which takes the message off the queue.
const LAUNCH_TTL_SECONDS = 10 * 60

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

/**
 * Stop pauses what waits now. `launching` names a waiting message the queue
 * starter was already handing to the agent before the pause: its turn is the
 * one Stop ends.
 */
export async function pauseQueue(
  queue: QueueOwner,
  now = new Date(),
): Promise<{ paused: boolean; launching: string | null }> {
  const waiting = (await readQueueStrict(queue)).filter(inTranscript)

  if (waiting.length === 0) return { paused: false, launching: null }
  const ids = waiting.map((message) => message.id)
  const raw = JSON.stringify({ at: now.toISOString(), ids } satisfies QueuePause)
  let launching: string | null

  if (!config.redis.enabled) {
    localPauses.set(pauseKey(queue), raw)
    launching = localLaunch.get(launchKey(queue))
  } else
    launching = (await mustRedis((c) =>
      c.eval(
        `redis.call('SET', KEYS[1], ARGV[1], 'EX', ARGV[2]) return redis.call('GET', KEYS[2]) or ''`,
        2,
        pauseKey(queue),
        launchKey(queue),
        raw,
        String(PAUSE_TTL_SECONDS),
      ),
    )) as string

  return { paused: true, launching: launching && ids.includes(launching) ? launching : null }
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

/** For the queue listing, which shows the pause but never fails for it. */
export async function queueShownPaused(userId: string, sessionId: string): Promise<boolean> {
  return await queueHeldByPause(userId, sessionId).catch(() => false)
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

/**
 * For the queue starter, once it holds the session and hands `send` to the
 * agent. It marks the message as launching unless a Stop paused the
 * queue meanwhile (edits and moves of it are refused from then on), then reads
 * it again: the agent gets it as it waits now. Null lets the session go: the
 * queue is paused, or its head changed or was taken back, and the next start
 * looks again once the caller lets it go. Inert while every queue flag is off.
 */
export async function reserveQueuedLaunch<T extends PendingUserMessage>(
  userId: string,
  sessionId: string,
  send: T,
): Promise<T | null> {
  const flags = config.mexericaMessageQueue

  if (!(flags.queueFirst || flags.reorder || flags.edit)) return send
  const queue = { userId, sessionId }

  if (!config.redis.enabled) {
    if (flags.queueFirst && localPauses.has(pauseKey(queue))) return null
    localLaunch.set(launchKey(queue), send.id)
  } else {
    const marked = await mustRedis((c) =>
      c.eval(
        `
          if ARGV[1] == '1' and redis.call('EXISTS', KEYS[1]) == 1 then return 0 end
          redis.call('SET', KEYS[2], ARGV[2], 'EX', ARGV[3])
          return 1
        `,
        2,
        pauseKey(queue),
        launchKey(queue),
        flags.queueFirst ? '1' : '0',
        send.id,
        String(LAUNCH_TTL_SECONDS),
      ),
    )

    if (marked !== 1) return null
  }
  const now = queueHead(await listPendingUserMessages(userId, sessionId), userId)[0]

  if (now?.id === send.id && now.chat) return { ...send, ...now }
  await releaseQueuedLaunch(queue, send.id)

  return null
}
