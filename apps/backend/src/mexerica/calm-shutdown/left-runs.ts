// The guard of a run lapses 90 s after its server dies. When every server is away for longer, this
// copy is what still says whose turn it was, so the next server takes it up, or says it was lost.
import { withRedis } from '@/lib/redis'

import type { ChainableCommander } from 'ioredis'

const LEFT_TTL_SEC = 24 * 60 * 60

export const leftRunKey = (userId: string, sessionId: string) =>
  `mexerica:agent:run-left:${userId}:${sessionId}`

/** Copies the guard as it is now, in the same write that refreshes it. */
export const keepRunCopy = (write: ChainableCommander, guard: string, copy: string) =>
  write
    .copy(guard, copy, 'REPLACE')
    .hset(copy, 'seen', String(Date.now()))
    .expire(copy, LEFT_TTL_SEC)

/**
 * Lua: offers the turn a guard, or its copy, names. Needs `run`, the key that names it, `handoffs`,
 * `owner`, `session` and `at`.
 */
export const OFFER_TURN = `
local team = redis.call('HGET', run, 'teamId')
if team and team ~= '' then
  local actor = redis.call('HGET', run, 'actorUserId')
  local turnKey = redis.call('HGET', run, 'turnKey')
  local human = redis.call('HGET', run, 'humanTurn')
  redis.call('HSETNX', handoffs, team .. ':' .. session, cjson.encode({
    teamId = team, conversationId = session, ownerUserId = owner,
    actorUserId = actor or owner, locale = 'en-US',
    turnKey = (turnKey and turnKey ~= '') and turnKey or nil,
    humanTurn = ({ ['true'] = true, ['false'] = false })[human],
    at = at, abandonedStreamId = redis.call('HGET', run, 'streamId')
  }))
end`

/**
 * A listed run whose guard is gone: it lapsed with no server up to sweep it. Its turn is offered as
 * old as its last sign of life, and the entry leaves the list, unless the guard came back.
 */
export const offerLeftRun = (
  { userId, sessionId }: { userId: string; sessionId: string },
  keys: { guard: string; runs: string; handoffs: string },
) =>
  withRedis((redis) =>
    redis.eval(
      `
      if redis.call('EXISTS', KEYS[1]) == 1 then return 0 end
      local run, handoffs, owner, session = KEYS[2], KEYS[4], ARGV[1], ARGV[2]
      local at = tonumber(redis.call('HGET', run, 'seen'))
      if at then
        ${OFFER_TURN}
        redis.call('DEL', run)
      end
      return redis.call('SREM', KEYS[3], owner .. ':' .. session)`,
      4,
      keys.guard,
      leftRunKey(userId, sessionId),
      keys.runs,
      keys.handoffs,
      userId,
      sessionId,
    ),
  )
