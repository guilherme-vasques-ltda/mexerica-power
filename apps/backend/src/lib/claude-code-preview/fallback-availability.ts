import { parseLocalRuntimeId } from '@/lib/agent/devices/local-runtime/address'
import { getAgentDevice } from '@/lib/agent/devices/store'

import type { RuntimeInstance } from './runtime-instances'

/** A cloud placement reserves its computer and hours for that work alone. */
export async function availableAsFallback(instance: RuntimeInstance): Promise<boolean> {
  if (instance.local?.modelOff) return false
  if (instance.kind !== 'local') return true

  const ref = parseLocalRuntimeId(instance.id)

  return !ref || !(await getAgentDevice(ref.userId, ref.deviceId))?.cloudWork
}
