// Reads this computer's OpenRouter keys on its own schedule and keeps what they have left for
// the tunnel status (MEP-794). Kept apart from the subscription usage sampler, which still skips
// custom providers: an OpenCode on an OpenRouter key reports the key, never its CLI's account.
// Keys are never kept here: a reading is cached under a keyed digest only this process can make.

import { createHmac, randomBytes } from 'node:crypto'
import path from 'node:path'

import { userDir } from '../local-runtime/controller-types.ts'
import { compatibleStore, readCustomProviders } from '../local-runtime/custom-provider.ts'

import { credentialRef, isCompatibleConnection } from './compatible-connection.ts'
import { isOpenRouterUrl } from './openrouter-usage.ts'

import type { KeyStore } from './compatible-connection.ts'
import type {
  OpenRouterReadError,
  OpenRouterReadResult,
  OpenRouterUsageData,
} from './openrouter-usage.ts'

export const OPENROUTER_SUCCESS_TTL_MS = 60_000
export const OPENROUTER_FAILURE_TTL_MS = 60_000
export const OPENROUTER_MAX_STALE_MS = 300_000
/** How often the keys are read again in the background; a save reads at once. */
export const OPENROUTER_SAMPLE_MS = 180_000
export const OPENROUTER_MAX_CONCURRENT = 4
const MAX_ENTRIES = 256

export type OpenRouterSourceProvider = 'opencode' | 'mexerica-engine'

/** One connection spending an OpenRouter key: an OpenCode (the default one has no instance id)
 *  or a Mexerica Engine profile. `key` resolves through the connection's own credential binding. */
export type OpenRouterSource = {
  provider: OpenRouterSourceProvider
  instanceId?: string
  key: () => Promise<string | null>
}

export type OpenRouterReading = {
  provider: OpenRouterSourceProvider
  instanceId?: string
  fetchedAt: string
  data?: OpenRouterUsageData
  error?: OpenRouterReadError
}

export type OpenRouterQuotaReport = { version: 1; readings: OpenRouterReading[] }

type Entry = {
  /** No new read before this. */
  until: number
  inFlight?: Promise<void>
  good?: { data: OpenRouterUsageData; at: number }
  error?: { reason: OpenRouterReadError; at: number }
}

/** A key that was refused: what it had left before no longer says anything. */
const refused = (reason: OpenRouterReadError) => reason === 'unauthorized' || reason === 'forbidden'

const utcDay = (at: number) => Math.floor(at / 86_400_000)

/** A reading from an earlier UTC day loses its daily figures: that day's allowance is over. */
function current(data: OpenRouterUsageData, at: number, now: number): OpenRouterUsageData {
  if (utcDay(at) === utcDay(now)) return data
  const { free_model_daily_requests: _daily, ...rest } = data

  if (rest.limit_reset !== 'daily') return rest
  const { limit: _limit, limit_remaining: _remaining, ...withoutBudget } = rest

  return withoutBudget
}

function limiter(max: number) {
  let running = 0
  const waiting: (() => void)[] = []

  return async <T>(task: () => Promise<T>): Promise<T> => {
    if (running >= max) await new Promise<void>((resolve) => waiting.push(resolve))
    running++
    try {
      return await task()
    } finally {
      running--
      waiting.shift()?.()
    }
  }
}

export function createOpenRouterSampler(deps: {
  sources: () => Promise<OpenRouterSource[]>
  read: (key: string) => Promise<OpenRouterReadResult>
  owner: () => string | null
  /** A new report is ready for the tunnel status. */
  notify: () => void
  now?: () => number
  sampleMs?: number
}) {
  const now = deps.now ?? Date.now
  // Only this process can make these digests, so a cache key never stands for a key elsewhere.
  const secret = randomBytes(32)
  const cache = new Map<string, Entry>()
  const limit = limiter(OPENROUTER_MAX_CONCURRENT)
  let generation = 0
  let owner: string | null = null
  let report: OpenRouterQuotaReport | undefined
  let published = 'null'
  let timer: ReturnType<typeof setInterval> | undefined

  const digest = (key: string) =>
    createHmac('sha256', secret)
      .update(owner ?? '')
      .update('\0')
      .update(key)
      .digest('base64url')

  function publish(next: OpenRouterQuotaReport | undefined) {
    const text = JSON.stringify(next ?? null)

    report = next
    if (text === published) return
    published = text
    deps.notify()
  }

  function clear() {
    generation++
    cache.clear()
    publish(undefined)
  }

  /** Reads the key unless a fresh answer, or a read already on its way, covers it. */
  function ensure(id: string, key: string): Promise<void> {
    const held = cache.get(id)

    if (held?.inFlight) return held.inFlight
    if (held && held.until > now()) return Promise.resolve()
    const entry: Entry = held ?? { until: 0 }

    cache.set(id, entry)
    entry.inFlight = limit(() => deps.read(key))
      .catch((): OpenRouterReadResult => ({ ok: false, reason: 'network' }))
      .then((result) => {
        const at = now()

        entry.inFlight = undefined
        // Cleared meanwhile (signed out, another owner): the answer belongs to nobody now.
        if (cache.get(id) !== entry) return
        if (result.ok) {
          entry.good = { data: result.data, at }
          entry.error = undefined
          entry.until = at + OPENROUTER_SUCCESS_TTL_MS
        } else {
          if (refused(result.reason)) entry.good = undefined
          entry.error = { reason: result.reason, at }
          entry.until = at + Math.max(OPENROUTER_FAILURE_TTL_MS, result.retryAfterMs ?? 0)
        }
      })

    return entry.inFlight
  }

  function readingOf(source: OpenRouterSource, entry: Entry | undefined, at: number) {
    const base = {
      provider: source.provider,
      ...(source.instanceId ? { instanceId: source.instanceId } : {}),
    }
    const good = entry?.good

    // A passing failure keeps the last good figures, with the instant they were read, a while.
    if (good && at - good.at <= OPENROUTER_MAX_STALE_MS)
      return {
        ...base,
        fetchedAt: new Date(good.at).toISOString(),
        data: current(good.data, good.at, at),
      }
    if (entry?.error)
      return {
        ...base,
        fetchedAt: new Date(entry.error.at).toISOString(),
        error: entry.error.reason,
      }

    return undefined
  }

  async function refresh(): Promise<void> {
    timer ??= setInterval(() => void refresh(), deps.sampleMs ?? OPENROUTER_SAMPLE_MS)
    timer.unref?.()
    const nextOwner = deps.owner()

    if (nextOwner !== owner) {
      clear()
      owner = nextOwner
    }
    if (!owner) return
    const started = generation
    const sources = await deps.sources().catch(() => [])
    const keyed = await Promise.all(
      sources.map(async (source) => {
        const key = await source.key().catch(() => null)

        if (!key || started !== generation) return { source, id: undefined }
        const id = digest(key)

        await ensure(id, key)

        return { source, id }
      }),
    )

    // A save, a removal or another owner since this pass began: that pass reports instead.
    if (started !== generation || deps.owner() !== owner) return
    const at = now()
    const used = new Set(keyed.flatMap(({ id }) => (id ? [id] : [])))

    for (const [id, entry] of cache)
      if (!used.has(id) && !entry.inFlight && (entry.until <= at || cache.size > MAX_ENTRIES))
        cache.delete(id)
    const readings = keyed
      .flatMap(({ source, id }) => {
        const reading = id ? readingOf(source, cache.get(id), at) : undefined

        return reading ? [reading] : []
      })
      .sort((a, b) =>
        `${a.provider}:${a.instanceId ?? ''}`.localeCompare(`${b.provider}:${b.instanceId ?? ''}`),
      )

    publish(readings.length ? { version: 1, readings } : undefined)
  }

  return {
    refresh,
    /** What the tunnel status carries now; undefined without an OpenRouter connection. */
    report: () => report,
    /** A key saved, replaced or removed: read again now rather than at the next tick. */
    changed: () => {
      generation++
      // OpenRouter's own wait still holds: a save is no reason to ask a key it slowed down.
      for (const entry of cache.values())
        if (entry.error?.reason !== 'rate_limited') entry.until = 0

      return refresh()
    },
    stop: () => {
      if (timer) clearInterval(timer)
      timer = undefined
      owner = null
      clear()
    },
    /** For tests: the cache's keys, which must never be a key itself. */
    cacheKeys: () => [...cache.keys()],
  }
}

/**
 * This owner's OpenCode connections to OpenRouter: the computer's own OpenCode and each added
 * one, each through its own saved credential binding, never a key shared between them.
 */
export function openCodeOpenRouterSources(
  dataDir: string,
  keys: KeyStore,
  userId: string,
  instances: readonly { instanceId: string; provider: string; state?: string }[],
): OpenRouterSource[] {
  const runtimes: { dir: string; instanceId?: string }[] = [
    { dir: userDir(dataDir, userId) },
    ...instances
      .filter((instance) => instance.provider === 'opencode' && instance.state !== 'pending')
      .map(({ instanceId }) => ({
        instanceId,
        dir: userDir(path.join(dataDir, 'instances', instanceId), userId),
      })),
  ]

  return runtimes.flatMap(({ dir, instanceId }): OpenRouterSource[] => {
    try {
      const saved = readCustomProviders(dir).opencode

      if (
        !isCompatibleConnection(saved) ||
        !saved[credentialRef] ||
        !isOpenRouterUrl(saved.baseUrl)
      )
        return []

      return [
        {
          provider: 'opencode',
          ...(instanceId ? { instanceId } : {}),
          key: () => compatibleStore(keys, dir).read(saved),
        },
      ]
    } catch {
      return []
    }
  })
}
