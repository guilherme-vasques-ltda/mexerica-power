export type Reply = { userId: string; teamId: string; sessionId: string; seq: number }

// Two missed four-second sidebar polls expire focus. A lost process or a request
// landing on another replica loses evidence, never an alert.
const FOCUS_MS = 9_000
const RETAIN_MS = 60_000
const key = ({ userId, teamId, sessionId, seq }: Reply) =>
  JSON.stringify([userId, teamId, sessionId, seq])

export function createSignals(now: () => number) {
  const focused = new Map<string, { teamId: string; at: number }>()
  const reads = new Map<string, number>()
  let swept = now()

  function sweep(at: number) {
    if (at - swept < RETAIN_MS) return
    swept = at
    for (const [id, value] of focused) if (at - value.at >= FOCUS_MS) focused.delete(id)
    for (const [id, time] of reads) if (at - time >= RETAIN_MS) reads.delete(id)
  }

  return {
    focus(userId: string, teamId: string) {
      const at = now()

      sweep(at)
      focused.set(userId, { teamId, at })
    },
    active({ userId, teamId }: Reply) {
      const seen = focused.get(userId)
      const at = now()

      return seen?.teamId === teamId && seen.at <= at && at - seen.at < FOCUS_MS
    },
    read(reply: Reply) {
      const at = now()

      sweep(at)
      const id = key(reply)
      const first = reads.get(id)

      if (first === undefined || at - first >= RETAIN_MS) reads.set(id, at)
    },
    readAt(reply: Reply) {
      const time = reads.get(key(reply))

      if (time !== undefined && now() - time < RETAIN_MS) return time

      return undefined
    },
  }
}

export const pushSignals = createSignals(Date.now)
