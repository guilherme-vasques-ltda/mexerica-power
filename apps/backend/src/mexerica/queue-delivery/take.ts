// Taking messages off a session's queue. They leave it into a reservation, in the same step: a reply
// that is late or lost is asked for again, and one that never comes puts them back where they
// waited. A turn keeps the reservation until its agent has the messages (holds.ts). One whose
// process died is put back by the queue's sweep (steer-claim-store), which every version runs.
import { randomUUID } from 'node:crypto'

import { config } from '@/config'

import { CLAIMED_SESSIONS_KEY, claimsKey, HOLD_MS, settleClaims } from './claims'
import { hold } from './holds'
import { askRedis } from './settle'

import type { PendingUserMessage } from '@/lib/agent/pending-message-types'
import type { Queue } from './claims'

// With its sender: a send's id is chosen by its client, and never takes another person's.
const wantKey = ({ id, source, actorUserId = '', computerWait }: PendingUserMessage) =>
  `${computerWait?.waitId ?? ''} ${source} ${actorUserId} ${id}`

// Asked again with the same operation, it answers with what that operation already took.
const TAKE = `
  local taken = {}
  while true do
    local stored = redis.call('HGET', KEYS[2], ARGV[1] .. ':' .. (#taken + 1))
    if not stored then break end
    taken[#taken + 1] = cjson.decode(stored).raw
  end
  if #taken > 0 then return taken end
  local wanted = {}
  for _, want in ipairs(cjson.decode(ARGV[4])) do wanted[want] = true end
  local before = nil
  local found = {}
  local items = redis.call('LRANGE', KEYS[1], 0, -1)
  for i = #items, 1, -1 do
    local ok, item = pcall(cjson.decode, items[i])
    local wait = ok and type(item) == 'table' and type(item.computerWait) == 'table' and item.computerWait.waitId or ''
    if ok and type(item) == 'table' and wanted[wait .. ' ' .. tostring(item.source) .. ' ' .. tostring(item.actorUserId or '') .. ' ' .. tostring(item.id)] then
      table.insert(found, 1, { raw = items[i], before = before })
    else before = redis.sha1hex(items[i]) end
  end
  for i, entry in ipairs(found) do
    redis.call('LREM', KEYS[1], 1, entry.raw)
    redis.call('HSET', KEYS[2], ARGV[1] .. ':' .. i, cjson.encode({
      raw = entry.raw, before = entry.before, turn = ARGV[5] == '1' or nil,
      owner = ARGV[1], steerId = ARGV[1], untilMs = tonumber(ARGV[2]) }))
    taken[i] = entry.raw
  end
  if #taken > 0 then redis.call('SADD', KEYS[3], ARGV[3]) end
  return taken
`

/**
 * Takes exactly these messages off Redis and returns them as they were stored. Null when Redis
 * never answered: they go back as soon as it does, or leave then with `onSilence` 'drop'. With
 * `forTurn`, they stay reserved until the turn they start has them.
 */
export async function takeStored(
  queue: Queue,
  messages: readonly PendingUserMessage[],
  { forTurn = false, onSilence = 'put-back' as 'put-back' | 'drop' } = {},
): Promise<string[] | null> {
  if (!config.redis.enabled || messages.length === 0) return []
  const op = randomUUID()
  const field = (_: unknown, i: number) => `${op}:${i + 1}`
  const wanted = JSON.stringify(messages.map(wantKey))
  const until = String(Date.now() + HOLD_MS)
  const taken = await askRedis((c) =>
    c.eval(
      TAKE,
      3,
      queue.key,
      claimsKey(queue.userId, queue.sessionId),
      CLAIMED_SESSIONS_KEY,
      op,
      until,
      `${queue.userId}:${queue.sessionId}`,
      wanted,
      forTurn ? '1' : '0',
    ),
  )

  if (!Array.isArray(taken)) {
    const back = onSilence === 'put-back' ? { back: true as const } : {}

    // It may have run, or run yet: whatever it took is settled once Redis answers.
    await settleClaims(
      queue,
      messages.map((message, i) => ({ field: field(message, i), ...back })),
    )

    return null
  }
  const raws = taken.filter((raw): raw is string => typeof raw === 'string')
  const fields = raws.map(field)

  if (forTurn) hold(queue, fields, raws)
  else
    await settleClaims(
      queue,
      fields.map((name) => ({ field: name })),
    )

  return raws
}
