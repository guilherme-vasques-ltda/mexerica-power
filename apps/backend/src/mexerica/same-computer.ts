import { parseLocalRuntimeId } from '@/lib/agent/devices/local-runtime/address'

/** Whether two agents are the same, or run on the same computer of the same person. */
export function sameComputer(runtimeId: string, otherId: string): boolean {
  if (runtimeId === otherId) return true
  const one = parseLocalRuntimeId(runtimeId)
  const other = parseLocalRuntimeId(otherId)

  return Boolean(one && other && one.userId === other.userId && one.deviceId === other.deviceId)
}
