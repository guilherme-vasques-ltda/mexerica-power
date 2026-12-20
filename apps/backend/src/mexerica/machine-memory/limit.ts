// MEP-997: the share of a machine's RAM above which it starts no new session. The machine keeps
// the switch (memory-limit.json) and reports it in its status; a host that reports none gets the
// default. Kept in step with apps/desktop/src/mexerica/machine-memory/limit.ts.
import { z } from 'zod'

export const MEMORY_LIMIT_MIN = 70
export const MEMORY_LIMIT_MAX = 95
export const MEMORY_LIMIT_DEFAULT = 90
export const MACHINE_MEMORY_FULL = 'machine_memory_full'

export const memoryLimitSchema = z
  .object({
    enabled: z.boolean(),
    percent: z.number().int().min(MEMORY_LIMIT_MIN).max(MEMORY_LIMIT_MAX),
  })
  .strict()
export type MemoryLimit = z.infer<typeof memoryLimitSchema>

export const DEFAULT_MEMORY_LIMIT: MemoryLimit = { enabled: true, percent: MEMORY_LIMIT_DEFAULT }

/** What uses the most memory on the machine: its Bots' processes, largest first. */
export const sessionMemorySchema = z
  .array(z.object({ label: z.string().max(80), bytes: z.number().finite().nonnegative() }))
  .max(5)

/** Used RAM as a share of the whole, or null when there is no reading. */
export function memoryPercent(memory: { used: number; total: number } | undefined | null) {
  if (!memory || memory.total <= 0) return null

  return Math.min(100, Math.max(0, (memory.used / memory.total) * 100))
}

/** The limit a machine keeps, or the default for a host that reports none. */
export const effectiveMemoryLimit = (reported: MemoryLimit | undefined): MemoryLimit =>
  reported ?? DEFAULT_MEMORY_LIMIT

/** Whether a machine at this share of RAM starts nothing new under its limit. */
export const memoryBlocked = (percent: number | null, limit: MemoryLimit) =>
  limit.enabled && percent !== null && percent > limit.percent
