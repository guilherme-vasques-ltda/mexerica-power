import { redisEnabled, withRedis } from '@/lib/redis'
import { sharedSignals } from './shared'

export type Reply = { userId: string; teamId: string; sessionId: string; seq: number }

const FOCUS_MS = 9_000
const RETAIN_MS = 60_000
const key = ({ userId, teamId, sessionId, seq }: Reply) =>
  JSON.stringify([userId, teamId, sessionId, seq])

export function createSignals(now: () => number, shared?: ReturnType<typeof sharedSignals>) {
  const focused = new Map<string, Map<string, { teamId: string; at: number }>>()
  const reads = new Map<string, number>()
  let swept = now()

  function sweep(at: number) {
    if (at - swept < RETAIN_MS) return
    swept = at
    for (const [id, devices] of focused) {
      for (const [login, value] of devices) if (at - value.at >= FOCUS_MS) devices.delete(login)
      if (!devices.size) focused.delete(id)
    }
    for (const [id, time] of reads) if (at - time >= RETAIN_MS) reads.delete(id)
  }

  return {
    async focus(userId: string, teamId: string, login?: string) {
      if (!login) return
      if (shared) return shared.focus(userId, teamId, login, FOCUS_MS)
      const at = now()

      sweep(at)
      const devices = focused.get(userId) ?? new Map<string, { teamId: string; at: number }>()

      devices.delete(login)
      const oldest = devices.keys().next().value

      if (devices.size >= 32 && oldest !== undefined) devices.delete(oldest)
      devices.set(login, { teamId, at })
      focused.set(userId, devices)
    },
    async start({ userId, teamId }: Reply) {
      if (shared) return shared.start(userId, teamId, FOCUS_MS)
      const at = now()
      const active = Array.from(focused.get(userId)?.values() ?? []).some(
        (seen) => seen.teamId === teamId && seen.at <= at && at - seen.at < FOCUS_MS,
      )

      return { active, at }
    },
    async read(reply: Reply) {
      if (shared) return shared.read(key(reply), RETAIN_MS)
      const at = now()

      sweep(at)
      const id = key(reply)
      const first = reads.get(id)

      if (first === undefined || at - first >= RETAIN_MS) reads.set(id, at)
    },
    async readAt(reply: Reply) {
      if (shared) return shared.readAt(key(reply))
      const time = reads.get(key(reply))

      if (time !== undefined && now() - time < RETAIN_MS) return time

      return undefined
    },
  }
}

export const pushSignals = createSignals(
  Date.now,
  redisEnabled() ? sharedSignals(withRedis) : undefined,
)
