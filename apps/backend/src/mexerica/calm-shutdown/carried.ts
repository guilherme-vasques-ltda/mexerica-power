// A turn taken from another server, or cut from its prompt when its computer moved, has no run
// lease that says who carries it. This record does: when its server dies, another one takes the
// turn instead of losing its answer (MEP-2656).
import { sessionsByConversation } from '@/lib/claude-code-preview/agent-chat-registry'
import {
  advertiseRuntimeHandoffs,
  runtimeHandoffField,
  sessionHandoff,
} from '@/lib/claude-code-preview/runtime-handoff-store'
import { tookSessionLast } from '@/lib/claude-code-preview/session-holder'
import { logError, logEvent } from '@/lib/observability'
import { replicaId, withRedis } from '@/lib/redis'

import type { RuntimeHandoff } from '@/lib/claude-code-preview/runtime-handoff-store'
import type { TeamSession } from '@/lib/claude-code-preview/team-openab-runtime'

const CARRIED_KEY = 'mexerica:agent:carried-turns'
const ALIVE_MS = 15_000
const TICK_MS = 2_000
const aliveKey = (server: string) => `mexerica:agent:carrier-alive:${server}`

type Carried = { server: string; handoff: Omit<RuntimeHandoff, 'at'> }

/** What this server recorded, by conversation, exactly as stored. */
const recorded = new Map<string, string>()

/** Deletes a record only while it still says the same, so whoever took the turn keeps theirs. */
const erase = (field: string, value: string) =>
  withRedis((redis) =>
    redis.eval(
      `if redis.call('HGET', KEYS[1], ARGV[1]) ~= ARGV[2] then return 0 end return redis.call('HDEL', KEYS[1], ARGV[1])`,
      1,
      CARRIED_KEY,
      field,
      value,
    ),
  )

/** A turn running here without its prompt: adopted, or cut from it when its computer moved. */
async function carries(session: TeamSession): Promise<boolean> {
  if (session.handoffAdoptionId) return true
  if (session.activeTurn || session.runtimeThreadStatus !== 'active') return false

  // Its last report may be old: another server can have taken the session since.
  return await tookSessionLast(session)
}

let writing: Promise<void> = Promise.resolve()

/** One at a time: a pass that began before a turn was taken must not erase its record. */
export function recordCarriedTurns(): Promise<void> {
  writing = writing.catch(() => {}).then(writeCarriedTurns)

  return writing
}

async function writeCarriedTurns(): Promise<void> {
  const now = new Map<string, string>()

  for (const session of sessionsByConversation.values()) {
    if (!(await carries(session))) continue
    const handoff = sessionHandoff(session)

    now.set(
      runtimeHandoffField(handoff),
      JSON.stringify({ server: replicaId, handoff } satisfies Carried),
    )
  }
  await withRedis((redis) => redis.set(aliveKey(replicaId), '1', 'PX', ALIVE_MS))
  for (const [field, value] of now) {
    if (recorded.get(field) === value) continue
    await withRedis((redis) => redis.hset(CARRIED_KEY, field, value))
    recorded.set(field, value)
  }
  for (const [field, value] of recorded) {
    if (now.has(field)) continue
    await erase(field, value)
    recorded.delete(field)
  }
}

/** Offers the turns of a server that no longer says it is alive, each one once. */
export async function offerTurnsOfDeadServers(): Promise<void> {
  const all = (await withRedis((redis) => redis.hgetall(CARRIED_KEY))) ?? {}
  const alive = new Map<string, boolean>()

  for (const [field, value] of Object.entries(all)) {
    const { server, handoff } = JSON.parse(value) as Carried

    // Its own name on a turn it does not know: an earlier process of this server died with it.
    if (server === replicaId) alive.set(server, recorded.get(field) === value)
    else if (!alive.has(server)) {
      // Unreadable is not dead: without an answer the turn stays with its server.
      const found = await withRedis((redis) => redis.exists(aliveKey(server)))

      alive.set(server, found !== 0)
    }
    if (alive.get(server) || (await erase(field, value)) !== 1) continue
    await advertiseRuntimeHandoffs([{ ...handoff, at: Date.now(), carrierDied: true }])
    logEvent('warn', 'agent.runtime_handoff.carrier_died', {
      team_id: handoff.teamId,
      session_id: handoff.conversationId,
    })
  }
}

/** A server that leaves in order has handed its turns on already. */
export async function forgetCarriedTurns(): Promise<void> {
  for (const [field, value] of recorded) await erase(field, value)
  recorded.clear()
}

/** Apart from the adoption loop: a slow adoption must not make this server look dead. */
export function startCarriedTurns(): () => void {
  let running = false
  const timer = setInterval(() => {
    if (running) return
    running = true
    void recordCarriedTurns()
      .then(offerTurnsOfDeadServers)
      .catch((error: unknown) => {
        logError('agent.runtime_handoff.carried_failed', error)
      })
      .finally(() => {
        running = false
      })
  }, TICK_MS)

  return () => {
    clearInterval(timer)
  }
}
