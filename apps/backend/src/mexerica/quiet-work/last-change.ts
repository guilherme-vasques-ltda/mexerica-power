// When a session's work last changed. The state the list reads lapses after ten minutes without a
// push, which is exactly when a person wants to know how long nothing has happened.
import { redisEnabled, withRedis } from '@/lib/redis'

import type { SessionExecutionState } from '@/lib/claude-code-preview/runtime-execution-snapshot'

const TTL_SECONDS = 86_400
const key = (teamId: string, openabSessionId: string) =>
  `mexerica:last-change:${teamId}:${openabSessionId}`

type Change = { epoch: string; revision: number; at: string }

/** The same snapshot again is no news, and an older one of the same runtime is none either. */
const NOTE = `
local stored = redis.call('GET', KEYS[1])
if stored then
  local prev = cjson.decode(stored)
  if prev.epoch == ARGV[1] and tonumber(prev.revision) >= tonumber(ARGV[2]) then return 0 end
end
redis.call('SET', KEYS[1], ARGV[3], 'EX', ARGV[4])
return 1`

// Without Redis one backend sees every session.
const local = new Map<string, Change>()

export function noteChange(
  teamId: string,
  openabSessionId: string,
  { state, epoch, revision }: SessionExecutionState,
  now = new Date(),
) {
  const id = key(teamId, openabSessionId)

  if (epoch === undefined || revision === undefined) return
  if (!redisEnabled()) {
    const held = local.get(id)

    if (state !== 'active') local.delete(id)
    else if (held?.epoch !== epoch || held.revision < revision)
      local.set(id, { epoch, revision, at: now.toISOString() })

    return
  }
  const change: Change = { epoch, revision, at: now.toISOString() }

  void withRedis((redis) =>
    redis.eval(NOTE, 1, id, epoch, String(revision), JSON.stringify(change), String(TTL_SECONDS)),
  )
}

/** When each session last changed; undefined where nothing was noted. */
export async function lastChanges(
  teamId: string,
  openabSessionIds: readonly (string | undefined)[],
): Promise<(string | undefined)[]> {
  const ids = openabSessionIds.map((id) => id && key(teamId, id))

  if (!redisEnabled()) return ids.map((id) => (id ? local.get(id)?.at : undefined))
  const asked = ids.flatMap((id) => (id ? [id] : []))
  const values = asked.length ? await withRedis((redis) => redis.mget(asked)) : null
  const byId = new Map(asked.map((id, index) => [id, values?.[index]]))

  return ids.map((id) => {
    const value = id ? byId.get(id) : undefined

    return value ? (JSON.parse(value) as Change).at : undefined
  })
}

/** The change as the running turn sees it: one from before the turn began says nothing of it. */
export function changedInRun(change: string | undefined, startedAt: string | null | undefined) {
  if (!change) return {}

  return { changedAt: startedAt && startedAt > change ? startedAt : change }
}
