import { parseLocalRuntimeId } from '@/lib/agent/devices/local-runtime/address'
import { getAgentDevice } from '@/lib/agent/devices/store'

import type { RuntimeInstance } from './runtime-instances'
import type { RuntimeQuota } from './runtime-quota'

const LOW_PERCENT_LEFT = 10
/** A tenth of a week is most of a day's work, so a long window is used closer to its end. */
const LOW_PERCENT_LEFT_LONG = 5
const LONG_WINDOW = /^(?:weekly|monthly|billing cycle)/iu
/** A window this close to its reset is not worth leaving the agent for. */
const RESET_GRACE_MS = 30 * 60_000

/** A cloud placement reserves its computer and hours for that work alone. */
export async function availableAsFallback(instance: RuntimeInstance): Promise<boolean> {
  if (instance.local?.modelOff) return false
  if (instance.kind !== 'local') return true

  const ref = parseLocalRuntimeId(instance.id)

  return !ref || !(await getAgentDevice(ref.userId, ref.deviceId))?.cloudWork
}

/** Some usage window is under its margin (10%, or 5% of a week or more) and does not reset within 30 minutes. */
export function lowOnUsage(quota: RuntimeQuota | undefined, now = Date.now()): boolean {
  if (!quota?.available) return false

  return quota.windows.some(
    (window) =>
      100 - window.usedPercent <
        (LONG_WINDOW.test(window.label) ? LOW_PERCENT_LEFT_LONG : LOW_PERCENT_LEFT) &&
      !(window.resetsAt && Date.parse(window.resetsAt) - now < RESET_GRACE_MS),
  )
}
