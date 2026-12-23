// Redis answers late, loses a reply or goes away for a while, and a command whose reply never came
// may still have run. Every step here can be repeated without changing its outcome, so it is asked
// again until Redis answers.
import { randomUUID } from 'node:crypto'

import { config } from '@/config'
import { logEvent } from '@/lib/observability'
import { withRedis } from '@/lib/redis'

import type { Redis } from 'ioredis'

type Op<T> = (client: Redis) => Promise<T>

const RETRY_MS = [100, 300]
const LATER_MS = 1_000
const LATER_MAX_MS = 15_000

const pause = (ms: number) =>
  new Promise<void>((resolve) => {
    setTimeout(resolve, ms).unref()
  })

async function attempt<T>(op: Op<T>): Promise<T | null> {
  try {
    return await withRedis(op)
  } catch {
    return null
  }
}

/**
 * Lua for a script that runs at most once, however often it is asked for: its repeat would store a
 * second copy. Its last key is one `opKey` for every ask.
 */
export const once = (script: string) =>
  `if redis.call('SET', KEYS[#KEYS], '1', 'NX', 'EX', 600) == false then return 1 end\n${script}`
export const opKey = () => `atlas:agentrun-pending-op:${randomUUID()}`

/** Asks a few times. Null when Redis never answered: whether `op` ran is then unknown. */
export async function askRedis<T>(op: Op<T>): Promise<T | null> {
  let reply = await attempt(op)

  for (const ms of config.redis.enabled ? RETRY_MS : []) {
    if (reply !== null) break
    await pause(ms)
    reply = await attempt(op)
  }

  return reply
}

// What each queue still has to settle, one step after the other, in the order it was asked.
const steps = new Map<string, Promise<unknown>>()

async function untilAnswered(key: string, op: Op<unknown>): Promise<void> {
  logEvent('warn', 'agent.pending_messages.settle_later', { queue: key })
  let ms = LATER_MS

  while ((await attempt(op)) === null) {
    await pause(ms)
    ms = Math.min(ms * 2, LATER_MAX_MS)
  }
}

/**
 * Runs `op` after what `key` still owes. Returns once Redis answered or the first tries were
 * spent; from then on it goes on in the background, for as long as this process lives.
 */
export async function settle(key: string, op: Op<unknown>): Promise<void> {
  if (!config.redis.enabled) return
  const before = steps.get(key)
  const first = (before ?? Promise.resolve()).then(() => askRedis(op))
  const done = first.then((reply) => (reply === null ? untilAnswered(key, op) : undefined))

  steps.set(key, done)
  void done.finally(() => {
    if (steps.get(key) === done) steps.delete(key)
  })
  // Behind a step that is already waiting for Redis, the caller does not wait too.
  if (!before) await first
}
