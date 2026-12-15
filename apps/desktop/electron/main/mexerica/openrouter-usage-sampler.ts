// Reads this computer's OpenRouter keys on its own schedule and keeps what they have left for
// the tunnel status (MEP-794). Kept apart from the subscription usage sampler, which still skips
// custom providers: an OpenCode on an OpenRouter key reports the key, never its CLI's account.
// Keys are never kept here: a reading is cached under a keyed digest only this process can make.

import { createHmac, randomBytes } from 'node:crypto'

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
const MAX_READINGS = 201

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
    if (running < max) running++
    else await new Promise<void>((resolve) => waiting.push(resolve))
    try {
      return await task()
    } finally {
      const next = waiting.shift()

      if (next) next()
      else running--
    }
  }
}

function readingOf(source: Omit<OpenRouterSource, 'key'>, entry: Entry | undefined, at: number) {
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
  let active: { source: Omit<OpenRouterSource, 'key'>; id: string }[] = []
  let activeKeys = new Set<string>()
  let published = 'null'
  let timer: ReturnType<typeof setInterval> | undefined

  const digest = (key: string) =>
    createHmac('sha256', secret)
      .update(owner ?? '')
      .update('\0')
      .update(key)
      .digest('base64url')

  function report(): OpenRouterQuotaReport | undefined {
    if (!owner || deps.owner() !== owner) return undefined
    const at = now()
    const readings = active.flatMap(({ source, id }) => {
      const reading = readingOf(source, cache.get(id), at)

      return reading ? [reading] : []
    })

    return readings.length ? { version: 1, readings } : undefined
  }

  function publish() {
    const text = JSON.stringify(report() ?? null)

    if (text === published) return
    published = text
    deps.notify()
  }

  function clear() {
    generation++
    cache.clear()
    active = []
    activeKeys.clear()
    publish()
  }

  /** Reads the key unless a fresh answer, or a read already on its way, covers it. */
  function ensure(id: string, key: string): Promise<void> {
    const held = cache.get(id)

    if (held?.inFlight) return held.inFlight
    if (held && held.until > now()) return Promise.resolve()
    const entry: Entry = held ?? { until: 0 }
    const startedFor = owner

    cache.set(id, entry)
    entry.inFlight = limit(async () => {
      if (deps.owner() !== startedFor || cache.get(id) !== entry || !activeKeys.has(id)) return
      const at = now()
      const result: OpenRouterReadResult = await deps.read(key).catch(() => ({
        ok: false,
        reason: 'network',
      }))
      const completedAt = now()

      if (cache.get(id) !== entry) return
      if (result.ok) {
        entry.good = { data: result.data, at }
        entry.error = undefined
        entry.until = completedAt + OPENROUTER_SUCCESS_TTL_MS
      } else {
        const discard = result.discardPrevious || refused(result.reason)

        if (discard) entry.good = undefined
        entry.error = { reason: result.reason, at: completedAt }
        entry.until = completedAt + Math.max(OPENROUTER_FAILURE_TTL_MS, result.retryAfterMs ?? 0)
        if (discard) publish()
      }
    }).finally(() => {
      entry.inFlight = undefined
    })

    return entry.inFlight
  }

  async function refresh(): Promise<void> {
    timer ??= setInterval(() => void refresh(), deps.sampleMs ?? OPENROUTER_SAMPLE_MS)
    timer.unref()
    const nextOwner = deps.owner()

    if (nextOwner !== owner) {
      clear()
      owner = nextOwner
    }
    if (!owner) return
    const started = generation
    const isCurrent = () => started === generation && deps.owner() === owner
    const sources = await deps.sources().catch(() => [])

    if (!isCurrent()) return
    const keyed = await Promise.all(
      sources
        .slice(0, MAX_READINGS)
        .map(async (source) => ({ source, key: await source.key().catch(() => null) })),
    )

    if (!isCurrent()) return
    const bound = keyed
      .flatMap(({ source, key }) => (key ? [{ source, key, id: digest(key) }] : []))
      .sort((a, b) =>
        `${a.source.provider}:${a.source.instanceId ?? ''}`.localeCompare(
          `${b.source.provider}:${b.source.instanceId ?? ''}`,
        ),
      )

    active = bound.map(({ source: { provider, instanceId }, id }) => ({
      source: { provider, instanceId },
      id,
    }))
    activeKeys = new Set(active.map(({ id }) => id))
    const at = now()

    for (const [id, entry] of cache)
      if (!activeKeys.has(id) && (entry.until <= at || cache.size > MAX_ENTRIES - activeKeys.size))
        cache.delete(id)
    publish()
    await Promise.all(bound.map(({ key, id }) => ensure(id, key)))
    if (isCurrent()) publish()
  }

  return {
    refresh,
    /** What the tunnel status carries now; undefined without an OpenRouter connection. */
    report,
    /** A key saved, replaced or removed: read again now rather than at the next tick. */
    changed: () => {
      generation++
      active = []
      activeKeys.clear()
      publish()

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
