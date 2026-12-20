// MEP-997: a machine above its RAM limit starts no new session. The server checks first; the
// machine refuses a new agent session itself too, for a server that does not check yet. What
// already runs is never touched. The limit lives on the machine, reported in its status and
// changed by whoever manages it (`method: 'memoryLimit'`).
import {
  MACHINE_MEMORY_FULL,
  memoryBlocked,
  memoryPercent,
} from '../../../../shared/mexerica/machine-memory.ts'

import { readMemoryLimit, writeMemoryLimit } from './prefs.ts'
import { sessionMemoryReader } from './sessions.ts'

import type { readDeviceMetrics } from '../../device-metrics.ts'
import type { MemoryLimit } from '../../../../shared/mexerica/machine-memory.ts'
import type { RunningRuntime } from '../../local-runtime/controller-types.ts'

type DeviceMetrics = NonNullable<Awaited<ReturnType<typeof readDeviceMetrics>>>
type Rpc = { jsonrpc?: unknown; id?: unknown; method?: unknown }

/** The JSON-RPC error answering a new session on a full machine, or null to let it through. */
export function refuseNewSession(
  data: unknown,
  percent: number | null,
  limit: MemoryLimit,
): string | null {
  if (typeof data !== 'string' || !data.includes('"session/new"')) return null
  if (!memoryBlocked(percent, limit)) return null
  let request: Rpc | null

  try {
    request = JSON.parse(data) as Rpc | null
  } catch {
    return null
  }
  if (!request || request.method !== 'session/new' || request.id === undefined) return null
  const used = Math.round(percent ?? 100)

  return JSON.stringify({
    jsonrpc: '2.0',
    id: request.id,
    error: {
      code: -32000,
      message: `This machine is using ${String(used)}% of its memory, above its ${String(limit.percent)}% limit, so it starts nothing new. Wait for memory to free up, or pick another machine.`,
      data: { reason: MACHINE_MEMORY_FULL, percent: used, limit: limit.percent },
    },
  })
}

export function hostMemoryLimit(dir: () => string, changed: () => void) {
  const prefs = {
    read: () => readMemoryLimit(dir()),
    write: (value: unknown) => writeMemoryLimit(dir(), value),
  }
  let percent: number | null = null

  return {
    /** Adds the limit to the status and answers `memoryLimit` requests before the rest. */
    wrap: <S extends object>(
      status: () => S,
      instances: ((request: unknown) => Promise<unknown>) | undefined,
    ): [() => S & { memoryLimit: MemoryLimit }, (request: unknown) => Promise<unknown>] => {
      const handle = (request: unknown): Promise<unknown> => {
        const req = (request ?? {}) as { method?: unknown; enabled?: unknown; percent?: unknown }

        if (req.method !== 'memoryLimit')
          return (
            instances?.(request) ?? Promise.reject(new Error('Instance management unavailable'))
          )
        try {
          const next = prefs.write({ enabled: req.enabled, percent: req.percent })

          changed()

          return Promise.resolve(next)
        } catch (error) {
          return Promise.reject(error instanceof Error ? error : new Error(String(error)))
        }
      }

      return [() => ({ ...status(), memoryLimit: prefs.read() }), handle]
    },
    /** The metrics the tunnel reports, with what uses the most RAM; remembers the last share. */
    sample: (
      read: () => Promise<DeviceMetrics | null>,
      runtimes: () => readonly Pick<RunningRuntime, 'pid' | 'provider'>[],
    ) => {
      const sessions = sessionMemoryReader(runtimes)

      return async (): Promise<DeviceMetrics | null> => {
        const metrics = await read().catch(() => null)

        percent = memoryPercent(metrics?.memory)
        if (!metrics) return null
        const top = sessions()

        return top?.length ? { ...metrics, sessions: top } : metrics
      }
    },
    /** A reply in place of a frame that would start a new session on a full machine. */
    refuse: (data: unknown) => refuseNewSession(data, percent, prefs.read()),
  }
}
