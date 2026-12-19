// MEP-997: the share of a machine's RAM above which it starts no new session. Shared by Electron
// and the renderer; kept in step with apps/backend/src/mexerica/machine-memory/limit.ts.

export const MEMORY_LIMIT_MIN = 70
export const MEMORY_LIMIT_MAX = 95
export const MEMORY_LIMIT_DEFAULT = 90
/** From here the meter turns yellow; above the limit, red. */
export const MEMORY_WARN_PERCENT = 75
export const MACHINE_MEMORY_FULL = 'machine_memory_full'

export type MemoryLimit = { enabled: boolean; percent: number }

/** What the settings offer: every 5% from the minimum to the maximum. */
export const LIMIT_CHOICES = Array.from(
  { length: (MEMORY_LIMIT_MAX - MEMORY_LIMIT_MIN) / 5 + 1 },
  (_, index) => MEMORY_LIMIT_MIN + index * 5,
)

export const DEFAULT_MEMORY_LIMIT: MemoryLimit = { enabled: true, percent: MEMORY_LIMIT_DEFAULT }

const record = (value: unknown): Record<string, unknown> | null =>
  value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null

/** A limit as saved or reported, or null when it is not one. */
export function parseMemoryLimit(value: unknown): MemoryLimit | null {
  const raw = record(value)

  if (!raw || typeof raw.enabled !== 'boolean') return null
  const { percent } = raw

  if (
    typeof percent !== 'number' ||
    !Number.isInteger(percent) ||
    percent < MEMORY_LIMIT_MIN ||
    percent > MEMORY_LIMIT_MAX
  )
    return null

  return { enabled: raw.enabled, percent }
}

/** Used RAM as a share of the whole, or null when there is no reading. */
export function memoryPercent(memory: { used: number; total: number } | undefined | null) {
  if (!memory || memory.total <= 0 || !Number.isFinite(memory.used)) return null

  return Math.min(100, Math.max(0, (memory.used / memory.total) * 100))
}

export const memoryBlocked = (percent: number | null, limit: MemoryLimit) =>
  limit.enabled && percent !== null && percent > limit.percent

/** The server's refusal of a new session on a full machine, read from its error details. */
export function machineMemoryRefusal(details: unknown): { percent: number; limit: number } | null {
  const raw = record(details)

  if (raw?.reason !== MACHINE_MEMORY_FULL) return null
  const { percent, limit } = raw

  return typeof percent === 'number' && typeof limit === 'number' ? { percent, limit } : null
}
