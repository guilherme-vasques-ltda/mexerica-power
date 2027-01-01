import { machineMemory, ramTone } from './presentation.ts'
import { detectHostPressure } from './pressureHandoff.ts'

import type { AgentDevice } from '../../api/device-types.ts'

export const MACHINE_MEMORY_POLL_MS = 5_000
const REST_POLL_MS = 30_000

/**
 * How long until the machine is read again: often while its numbers are on screen, near a limit
 * or on their way, seldom while it has room or cannot be read.
 */
export function memoryPollMs(device: AgentDevice | undefined, watched: boolean): number {
  if (watched) return MACHINE_MEMORY_POLL_MS
  const memory = machineMemory(device)
  const tight = memory?.percent != null && ramTone(memory.percent, memory.limit) !== 'neutral'
  const arriving = device?.metricsStatus === 'waiting' || device?.metricsStatus === 'stale'

  return arriving || tight || memory?.blocked || detectHostPressure(device)
    ? MACHINE_MEMORY_POLL_MS
    : REST_POLL_MS
}
