import type { K8sWatchMetricsUpdate } from '../shared/types/watch-types.ts'

export type Subscriber = {
  context: string
  namespace: string | null
  onUpdates: (updates: K8sWatchMetricsUpdate[]) => void
}

export const POLL_MS = 10_000

/** One subscriber and one poll timer per scopeKey; `poll` runs at once on attach, then every tick. */
export function createMetricsPoller<S>(poll: (sub: S) => Promise<void>) {
  const subscribers = new Map<string, S>()
  const timers = new Map<string, NodeJS.Timeout>()
  const tick = (scopeKey: string) => {
    const sub = subscribers.get(scopeKey)

    if (sub) void poll(sub)
  }

  return {
    get: (scopeKey: string) => subscribers.get(scopeKey),
    attach: (scopeKey: string, sub: S) => {
      subscribers.set(scopeKey, sub)
      if (timers.has(scopeKey)) return
      tick(scopeKey)
      timers.set(
        scopeKey,
        setInterval(() => tick(scopeKey), POLL_MS),
      )
    },
    detach: (scopeKey: string) => {
      subscribers.delete(scopeKey)
      clearInterval(timers.get(scopeKey))
      timers.delete(scopeKey)
    },
  }
}

export function shapeUsage(cpu: number, memory: number): { cpu: number; memory: number } {
  return {
    cpu: Math.round(cpu),
    memory: Math.round(memory / (1024 * 1024)) * 1024 * 1024,
  }
}
