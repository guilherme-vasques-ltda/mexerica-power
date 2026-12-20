// MEP-997: the RAM a machine reports and the limit it keeps, as the devices list shows them, so
// the chat, the Tower and the Berga read the same number the admission check uses.
import { effectiveMemoryLimit, memoryBlocked, memoryPercent } from './limit'

import type { MemoryLimit } from './limit'

export type MachineMemoryFields = {
  memoryLimit: MemoryLimit
  /** The machine keeps its own limit and takes a new one; an older host only gets the default. */
  memoryLimitAdjustable: boolean
  memoryPercent: number | null
  /** Only a live reading blocks: a machine that stopped reporting is not held on an old one. */
  memoryBlocked: boolean
}

export function machineMemoryFields(
  reported: MemoryLimit | undefined,
  memory: { used: number; total: number } | undefined,
  live: boolean,
): MachineMemoryFields {
  const memoryLimit = effectiveMemoryLimit(reported)
  const percent = memoryPercent(memory)

  return {
    memoryLimit,
    memoryLimitAdjustable: reported !== undefined,
    memoryPercent: percent === null ? null : Math.round(percent * 10) / 10,
    memoryBlocked: live && memoryBlocked(percent, memoryLimit),
  }
}
