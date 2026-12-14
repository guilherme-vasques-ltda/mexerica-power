import { withRedis } from '@/lib/redis'

import type { Sent } from './chat'

/**
 * Requests said in a call through a provider that gives no word times (Gemini): the server cannot
 * prove the words were the person's, so while one of them waits or runs its conversation does not
 * count as Full Access, and whatever the runtime asks is a card in the app. Kept per conversation,
 * in this process and in Redis when there is one, so another replica sees it. A hold lapses on its
 * own: a request left in the queue after its call ended is still covered.
 */

/** How long a request may wait and run before its hold lapses. */
export const UNPROVEN_TTL_MS = 2 * 60 * 60 * 1000

const key = (sessionId: string) => `mexerica:voice:unproven:${sessionId}`
const local = new Map<string, Map<string, number>>()

/** Holds the conversation; the returned release ends this hold alone. */
export async function holdUnproven(
  sessionId: string,
  id: string,
  now = Date.now(),
): Promise<() => Promise<void>> {
  const until = now + UNPROVEN_TTL_MS
  const holds = local.get(sessionId) ?? new Map<string, number>()

  local.set(sessionId, holds.set(id, until))
  await withRedis(async (client) => {
    await client.zadd(key(sessionId), until, id)
    await client.pexpire(key(sessionId), UNPROVEN_TTL_MS)
  }).catch(() => null)

  return async () => {
    holds.delete(id)
    if (holds.size === 0) local.delete(sessionId)
    await withRedis((client) => client.zrem(key(sessionId), id)).catch(() => null)
  }
}

/** Whether a request whose speaker is not proven waits or runs in this conversation now. */
export async function unprovenVoiceTurn(sessionId: string, now = Date.now()): Promise<boolean> {
  const holds = local.get(sessionId)

  for (const [id, until] of holds ?? []) if (until <= now) holds?.delete(id)
  if (holds?.size) return true
  const shared = await withRedis(async (client) => {
    await client.zremrangebyscore(key(sessionId), 0, now)

    return client.zcard(key(sessionId))
  }).catch(() => null)

  return typeof shared === 'number' && shared > 0
}

/**
 * A send that holds its conversation from before the message is taken until the turn that took it
 * is over. A queued request whose turn is not known keeps its hold until it lapses: the call may
 * have ended while it still waits to run.
 */
export function whileUnproven(
  sessionId: string,
  send: (text: string, over?: () => boolean) => Promise<Sent | null>,
  newId: () => string = () => crypto.randomUUID(),
): (text: string, over?: () => boolean) => Promise<Sent | null> {
  return async (text, over) => {
    const release = await holdUnproven(sessionId, newId())
    const sent = await send(text, over).catch(async (error: unknown) => {
      await release()
      throw error
    })

    if (!sent?.done) await release()
    else
      void sent.done.then(
        (runId) => (sent.queued && !runId ? undefined : release()),
        () => undefined,
      )

    return sent
  }
}
