// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Moving waiting messages within a session's queue.

import { config } from '@/config'
import { computerWaitBarrier } from '@/mexerica/computer-wait/barrier'
import { computerWaitPinned, crossesComputerWait } from '@/mexerica/computer-wait/rules'

import { localQueues, pendingKey, tryRedis } from './pending-messages'

import type { PendingUserMessage } from './pending-message-types'

/**
 * Run these waiting messages in this order, in the places they hold: they swap
 * among themselves and every other message stays where it is. False when one is
 * not waiting any more, or an id repeats; nothing changes then. Redis does it in
 * one step, so a take racing it removes a message by its own value either way.
 */
export async function reorderPendingUserMessages(
  userId: string,
  sessionId: string,
  ids: readonly string[],
): Promise<boolean> {
  if (ids.length === 0) return true
  if (new Set(ids).size !== ids.length) return false
  const key = pendingKey(userId, sessionId)
  const raws = config.redis.enabled ? await tryRedis((c) => c.lrange(key, 0, -1)) : null

  if (config.redis.enabled && !raws) return false
  const local = localQueues.get(key)
  const queue = raws ? raws.map(parseEntry) : [...(local ?? [])]
  const byId = new Map(
    queue.flatMap((message) => (message ? [[message.id, message] as const] : [])),
  )
  const places = queue.flatMap((message, index) =>
    message && ids.includes(message.id) ? [index] : [],
  )

  if (places.length !== ids.length || !ids.every((id) => byId.has(id))) return false
  const barrier = await computerWaitBarrier(userId, sessionId)

  if (
    (barrier && !queue.some((entry) => entry?.computerWait?.waitId === barrier._id)) ||
    crossesComputerWait(queue, places)
  )
    throw computerWaitPinned()

  // Numbers (or legacy arrival times) describe the slots: an entry moved into a slot takes its order key.
  const moved = places.map((place, i) => {
    const entry = byId.get(ids[i]!)!
    const slot = queue[place]
    const unsequenced =
      typeof slot?.queueSequence !== 'number' || typeof entry.queueSequence !== 'number'

    return {
      ...entry,
      queueSequence: slot?.queueSequence,
      ...(unsequenced && slot?.receivedAt ? { receivedAt: slot.receivedAt } : {}),
    }
  })

  if (!raws) {
    const current = localQueues.get(key)

    if (current?.length !== queue.length || current.some((entry, index) => entry !== queue[index]))
      return false
    const next = current.slice()

    for (const [i, place] of places.entries()) next[place] = moved[i]!
    localQueues.set(key, next)

    return true
  }
  const writes = places.map((place, i) => [place, raws[place], JSON.stringify(moved[i])])
  const result = await tryRedis((c) =>
    c.eval(
      `
        local changes = cjson.decode(ARGV[1])
        local items = redis.call('LRANGE', KEYS[1], 0, -1)
        local held = ARGV[2] == ''
        local first = changes[1][1] + 1
        local last = changes[#changes][1] + 1
        for i, raw in ipairs(items) do
          local ok, item = pcall(cjson.decode, raw)
          if ok and type(item) == 'table' and type(item.computerWait) == 'table' then
            if i >= first and i <= last then return -1 end
            if item.computerWait.waitId == ARGV[2] then held = true end
          end
        end
        if not held then return -1 end
        for _, change in ipairs(changes) do
          if items[change[1] + 1] ~= change[2] then return 0 end
        end
        for _, change in ipairs(changes) do
          redis.call('LSET', KEYS[1], change[1], change[3])
        end
        return 1
      `,
      1,
      key,
      JSON.stringify(writes),
      barrier?._id ?? '',
    ),
  )

  if (result === -1) throw computerWaitPinned()

  return result === 1
}

function parseEntry(raw: string): PendingUserMessage | undefined {
  try {
    const message = JSON.parse(raw) as PendingUserMessage | null

    return message?.id ? message : undefined
  } catch {
    return undefined
  }
}
