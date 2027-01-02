// A send keeps waiting in its queue while its turn starts, and its sender can move it meanwhile. A
// move gives it another place's order key, so the turn that ends finds it by who sent it and which
// try it is, never by the value it was launched with.
import type { PendingUserMessage } from '@/lib/agent/pending-message-types'
import type { Redis } from 'ioredis'

const attemptsOf = ({ attempts = 0 }: PendingUserMessage) => attempts

const sameSend = (a: PendingUserMessage, b: PendingUserMessage) =>
  a.id === b.id &&
  a.source === b.source &&
  a.actorUserId === b.actorUserId &&
  a.computerWait?.waitId === b.computerWait?.waitId

/** The try a turn was launched with, wherever it waits now. One put back for another try is not it. */
export const sameTry = (launched: PendingUserMessage, waiting: PendingUserMessage) =>
  sameSend(launched, waiting) &&
  attemptsOf(launched) === attemptsOf(waiting) &&
  launched.chat?.streamId === waiting.chat?.streamId

/** `waiting` as the refused try leaves it: counted, where its sender moved it. Null when it is not that try. */
export function recounted(
  counted: PendingUserMessage,
  waiting: PendingUserMessage,
): PendingUserMessage | null {
  if (!sameSend(counted, waiting) || attemptsOf(waiting) >= attemptsOf(counted)) return null

  return {
    ...waiting,
    ...(waiting.chat && counted.chat
      ? { chat: { ...waiting.chat, streamId: counted.chat.streamId } }
      : {}),
    attempts: counted.attempts,
    awayTries: counted.awayTries,
    retryAfter: counted.retryAfter,
    refusedAt: counted.refusedAt,
    usageHold: counted.usageHold,
    memoryHold: counted.memoryHold,
  }
}

function parse(raw: string): PendingUserMessage | null {
  try {
    return JSON.parse(raw) as PendingUserMessage | null
  } catch {
    return null
  }
}

const REPLACE = `
  for i, raw in ipairs(redis.call('LRANGE', KEYS[1], 0, -1)) do
    if raw == ARGV[1] then redis.call('LSET', KEYS[1], i - 1, ARGV[2]) return 1 end
  end
  return 0
`
const TRIES = 5

/** Counts a refused send that was moved while it started. Can be repeated: a counted one is left alone. */
export async function recountMoved(c: Redis, key: string, counted: PendingUserMessage) {
  for (let i = 0; i < TRIES; i++) {
    let found: { raw: string; next: PendingUserMessage } | undefined

    for (const raw of await c.lrange(key, 0, -1)) {
      const waiting = parse(raw)
      const next = waiting && recounted(counted, waiting)

      if (next) found ??= { raw, next }
    }
    if (!found) return
    // Moved again since it was read: look for it once more.
    if ((await c.eval(REPLACE, 1, key, found.raw, JSON.stringify(found.next))) === 1) return
  }
  throw new Error('A refused message kept moving')
}

/** Takes the try a turn ran off the queue, if it still waits there. Can be repeated. */
export async function dropTry(c: Redis, key: string, launched: PendingUserMessage) {
  for (let i = 0; i < TRIES; i++) {
    const raw = (await c.lrange(key, 0, -1)).find((entry) => {
      const waiting = parse(entry)

      return waiting !== null && sameTry(launched, waiting)
    })

    if (raw === undefined || (await c.lrem(key, 1, raw)) === 1) return
  }
  throw new Error('A finished message kept moving')
}
