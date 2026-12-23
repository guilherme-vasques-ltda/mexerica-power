// The reservations of a session's queue: messages taken off it that are not known to be delivered.
// A steer's live here too (steer-claim-store), so every version's sweep finds an abandoned one.
import { settle } from './settle'

export type Queue = { userId: string; sessionId: string; key: string; index: string }

export const claimsKey = (userId: string, sessionId: string) =>
  `atlas:agentrun-steer-claims:${userId}:${sessionId}`

// The sessions holding a reservation, so the sweep never walks the keyspace.
export const CLAIMED_SESSIONS_KEY = 'atlas:agentrun-steer-claimed-sessions'

/** A turn renews its reservation well within this; without a renewal its process is gone. */
export const HOLD_MS = 60_000

/** A reservation as stored: `turn` when a turn keeps it until its agent has the message. */
export type TakeClaim = { raw: string; before?: string; turn?: boolean }

/**
 * Lua: puts a reserved message back where it waited: before the entry that followed it, or else
 * before the first that arrived after it. One already waiting again is left alone.
 */
const PUT_BACK_LUA = `
  local function putBack(queue, claim, raw)
    local mine = cjson.decode(claim.raw)
    local at = mine.receivedAt or ''
    local anchor, later = nil, nil
    for _, entry in ipairs(redis.call('LRANGE', queue, 0, -1)) do
      local ok, item = pcall(cjson.decode, entry)
      ok = ok and type(item) == 'table'
      if ok and item.id == mine.id and item.source == mine.source
        and item.actorUserId == mine.actorUserId and not item.computerWait then return end
      if claim.before and redis.sha1hex(entry) == claim.before then anchor = anchor or entry end
      if ok and type(item.receivedAt) == 'string' and item.receivedAt > at then later = later or entry end
    end
    anchor = anchor or later
    if anchor then redis.call('LINSERT', queue, 'BEFORE', anchor, raw)
    else redis.call('RPUSH', queue, raw) end
  end
`

// ARGV[3..] are pairs: a reservation, and what goes back in the queue for it ('' retires it).
const SETTLE_CLAIMS = `
  ${PUT_BACK_LUA}
  local settled = 0
  for i = 3, #ARGV, 2 do
    local stored = redis.call('HGET', KEYS[2], ARGV[i])
    if stored then
      settled = settled + 1
      if ARGV[i + 1] ~= '' then
        local claim = cjson.decode(stored)
        putBack(KEYS[1], claim, ARGV[i + 1] == ARGV[1] and claim.raw or ARGV[i + 1])
        redis.call('SADD', KEYS[3], ARGV[2])
      end
      redis.call('HDEL', KEYS[2], ARGV[i])
    end
  end
  return settled
`

const AS_STORED = 'as-stored'

/**
 * Settles reservations: `back` is what goes back in the queue in each one's place, `true` for
 * the message as it was, and nothing when it left for good.
 */
export async function settleClaims(
  { userId, sessionId, key, index }: Queue,
  claims: readonly { field: string; back?: string | true }[],
): Promise<void> {
  if (claims.length === 0) return
  await settle(key, (c) =>
    c.eval(
      SETTLE_CLAIMS,
      3,
      key,
      claimsKey(userId, sessionId),
      index,
      AS_STORED,
      `${userId}:${sessionId}`,
      ...claims.flatMap(({ field, back }) => [field, back === true ? AS_STORED : (back ?? '')]),
    ),
  )
}
