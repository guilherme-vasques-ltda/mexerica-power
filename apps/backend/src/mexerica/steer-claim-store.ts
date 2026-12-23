// A waiting message sent now as a steer is reserved, not left in the queue: the
// queue never starts a reserved message, so a turn ending while the runtime
// accepts the steer cannot also run it. A steer the runtime refused puts it back
// where it waited; an accepted one retires it; any other outcome leaves it
// reserved until stale, then the sweep retires it if its steer is on record and
// puts it back otherwise.

import { agentMessages } from '@/lib/agent/db/shared'
import {
  localQueues,
  pendingKey,
  QUEUED_SESSIONS_KEY,
  queuedSession,
} from '@/lib/agent/pending-messages'
import { withRedis } from '@/lib/redis'
import { CLAIMED_SESSIONS_KEY, claimsKey } from '@/mexerica/queue-delivery/claims'
import { returnAbandoned } from '@/mexerica/queue-delivery/deliver'

import { computerWaitPinned } from './computer-wait/rules'

import type { PendingUserMessage } from '@/lib/agent/pending-message-types'
import type { Redis } from 'ioredis'

/** Longer than any steer round trip (connect, files, call), so only an abandoned one expires. */
export const STEER_CLAIM_MS = 120_000

type Claim = {
  raw: string
  owner: string
  steerId: string
  untilMs: number
  /** Taken by a turn whose agent did not have it yet (queue-delivery). */
  turn?: boolean
}

export const localClaims = new Map<string, Map<string, Claim>>()

// Without Redis, the sessions holding a reservation in this process.
const localClaimedSessions = new Set<string>()

async function tryRedis<T>(op: (client: Redis) => Promise<T>): Promise<T | null> {
  try {
    return await withRedis(op)
  } catch {
    return null
  }
}

function parse(raw: unknown): PendingUserMessage | null {
  if (typeof raw !== 'string') return null
  try {
    return JSON.parse(raw) as PendingUserMessage
  } catch {
    return null
  }
}

const CLAIM = `
  for _, raw in ipairs(redis.call('LRANGE', KEYS[1], 0, -1)) do
    local ok, item = pcall(cjson.decode, raw)
    if ok and type(item) == 'table' and item.computerWait then return -1 end
    if ok and type(item) == 'table' and item.id == ARGV[1] then
      redis.call('LREM', KEYS[1], 1, raw)
      redis.call('HSET', KEYS[2], ARGV[1],
        cjson.encode({ raw = raw, owner = ARGV[2], steerId = ARGV[3], untilMs = tonumber(ARGV[4]) }))
      redis.call('SADD', KEYS[3], ARGV[5])
      redis.call('SADD', KEYS[4], ARGV[5])
      return raw
    end
  end
  return false
`

// ARGV[3] = '1' puts the message back where it waited; otherwise it is retired.
const SETTLE = `
  local stored = redis.call('HGET', KEYS[2], ARGV[1])
  if not stored then return 0 end
  local claim = cjson.decode(stored)
  if claim.owner ~= ARGV[2] then return 0 end
  redis.call('HDEL', KEYS[2], ARGV[1])
  if ARGV[3] == '1' then
    local at = cjson.decode(claim.raw).receivedAt or ''
    local later = nil
    for _, raw in ipairs(redis.call('LRANGE', KEYS[1], 0, -1)) do
      local ok, item = pcall(cjson.decode, raw)
      if ok and type(item) == 'table' and type(item.receivedAt) == 'string' and item.receivedAt > at then
        later = raw
        break
      end
    end
    if later then redis.call('LINSERT', KEYS[1], 'BEFORE', later, claim.raw)
    else redis.call('RPUSH', KEYS[1], claim.raw) end
    redis.call('SADD', KEYS[3], ARGV[4])
  end
  return 1
`

/** Takes one waiting message off the queue into a reservation `owner` holds. */
export async function claimQueued(
  userId: string,
  sessionId: string,
  messageId: string,
  owner: string,
  steerId: string,
): Promise<PendingUserMessage | null> {
  const key = pendingKey(userId, sessionId)
  const untilMs = Date.now() + STEER_CLAIM_MS
  const local = localQueues.get(key) ?? []
  const index = local.findIndex((message) => message.id === messageId)

  if (index >= 0) {
    if (local.slice(0, index + 1).some((message) => message.computerWait))
      throw computerWaitPinned()
    const [message] = local.splice(index, 1)

    if (local.length === 0) localQueues.delete(key)
    const claims = localClaims.get(key) ?? new Map<string, Claim>()

    claims.set(messageId, { raw: JSON.stringify(message), owner, steerId, untilMs })
    localClaims.set(key, claims)
    localClaimedSessions.add(queuedSession(userId, sessionId))

    return message ?? null
  }
  const raw = await tryRedis((c) =>
    c.eval(
      CLAIM,
      4,
      key,
      claimsKey(userId, sessionId),
      QUEUED_SESSIONS_KEY,
      CLAIMED_SESSIONS_KEY,
      messageId,
      owner,
      steerId,
      String(untilMs),
      queuedSession(userId, sessionId),
    ),
  )

  if (raw === -1) throw computerWaitPinned()

  return parse(raw)
}

/** Where it waited: before the first message that arrived after it. */
function inArrivalOrder(queue: PendingUserMessage[], message: PendingUserMessage) {
  const later = queue.findIndex((entry) => entry.receivedAt > message.receivedAt)

  return later < 0 ? [...queue, message] : queue.toSpliced(later, 0, message)
}

function settleLocal(key: string, messageId: string, owner: string, back: boolean) {
  const claims = localClaims.get(key)
  const claim = claims?.get(messageId)

  if (!claims || claim?.owner !== owner) return false
  claims.delete(messageId)
  if (claims.size === 0) localClaims.delete(key)
  const message = parse(claim.raw)

  if (back && message) localQueues.set(key, inArrivalOrder(localQueues.get(key) ?? [], message))

  return true
}

async function settle(
  userId: string,
  sessionId: string,
  messageId: string,
  owner: string,
  back: boolean,
): Promise<boolean> {
  const key = pendingKey(userId, sessionId)

  if (settleLocal(key, messageId, owner, back)) return true
  const settled = await tryRedis((c) =>
    c.eval(
      SETTLE,
      3,
      key,
      claimsKey(userId, sessionId),
      QUEUED_SESSIONS_KEY,
      messageId,
      owner,
      back ? '1' : '0',
      queuedSession(userId, sessionId),
    ),
  )

  return settled === 1
}

/** The steer was refused or failed: the message waits again where it waited. */
export const releaseClaim = (userId: string, sessionId: string, messageId: string, owner: string) =>
  settle(userId, sessionId, messageId, owner, true)

/** The runtime took the steer: the message is delivered and leaves for good. */
export const retireClaim = (userId: string, sessionId: string, messageId: string, owner: string) =>
  settle(userId, sessionId, messageId, owner, false)

async function steerOnRecord(userId: string, sessionId: string, steerId: string) {
  return (
    (await agentMessages().findOne(
      { userId, sessionId, parts: { $elemMatch: { type: 'data-steering', 'data.id': steerId } } },
      { projection: { _id: 1 } },
    )) !== null
  )
}

/**
 * Settles the reservations nobody settled in time: one whose steer is on record
 * was delivered and is retired; any other waits again where it waited. Returns how
 * many went back to the queue and whether any reservation is still held.
 */
export async function settleStaleClaims(
  userId: string,
  sessionId: string,
  now = Date.now(),
  onRecord = steerOnRecord,
): Promise<{ back: number; held: boolean }> {
  const key = pendingKey(userId, sessionId)
  const stored = localClaims.get(key)
  const entries: [string, Claim][] = stored
    ? [...stored.entries()]
    : Object.entries(
        (await tryRedis((c) => c.hgetall(claimsKey(userId, sessionId)))) ?? {},
      ).flatMap(([id, value]) => {
        try {
          return [[id, JSON.parse(value) as Claim] as [string, Claim]]
        } catch {
          return []
        }
      })
  let back = 0
  let held = false

  for (const [id, claim] of entries) {
    if (claim.untilMs > now) {
      held = true
      continue
    }
    if (claim.turn) {
      const returned = await returnAbandoned(userId, sessionId, id, claim).catch(() => null)

      if (returned === null) held = true
      else if (returned) back += 1
      continue
    }
    const delivered = await onRecord(userId, sessionId, claim.steerId).catch(() => null)

    if (delivered === null) held = true
    else if (await settle(userId, sessionId, id, claim.owner, !delivered)) back += delivered ? 0 : 1
  }

  return { back, held }
}

/**
 * Called on the queue's periodic sweep: settles every stale reservation, in
 * Redis and in this process.
 */
export async function sweepStaleClaims(now = Date.now(), onRecord = steerOnRecord) {
  const shared = (await tryRedis((c) => c.smembers(CLAIMED_SESSIONS_KEY))) ?? []
  const members = new Set([...shared, ...localClaimedSessions])

  for (const member of members) {
    const [userId = '', ...rest] = member.split(':')
    const sessionId = rest.join(':')
    const { held } = await settleStaleClaims(userId, sessionId, now, onRecord)

    if (!localClaims.has(pendingKey(userId, sessionId))) localClaimedSessions.delete(member)

    if (!held)
      await tryRedis((c) =>
        c.eval(
          `if redis.call('EXISTS', KEYS[1]) == 0 then return redis.call('SREM', KEYS[2], ARGV[1]) end return 0`,
          2,
          claimsKey(userId, sessionId),
          CLAIMED_SESSIONS_KEY,
          member,
        ),
      )
  }
}
