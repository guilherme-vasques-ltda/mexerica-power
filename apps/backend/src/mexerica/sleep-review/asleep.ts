import { config } from '@/config'
import { freeAllowance, IDLE_PAUSE_MS } from '@/lib/agent/devices/box-free'
import { subscribedTeams } from '@/lib/agent/devices/box-free-sweep'
import { parseLocalRuntimeId } from '@/lib/agent/devices/local-runtime/address'
import { isDevicePresent } from '@/lib/agent/devices/presence'
import { getAgentDevice } from '@/lib/agent/devices/store'
import { idleLimit, PLAN_IDLE_MS } from '@/mexerica/box-idle/policy'

import type { AgentDevice, AgentDeviceBox } from '@/lib/agent/devices/store'

async function pauseLimit(box: AgentDeviceBox, now: number): Promise<number | null> {
  if (box.accountId) return idleLimit(box, now)
  if ((await subscribedTeams([box.teamId])).has(box.teamId))
    return config.box.planSleep ? PLAN_IDLE_MS : null

  return freeAllowance() ? IDLE_PAUSE_MS : null
}

export async function sleepingBox(
  runtimeId: string | undefined,
): Promise<{ device: AgentDevice; pauseAfterMs: number | null } | null> {
  const ref = runtimeId ? parseLocalRuntimeId(runtimeId) : undefined

  if (!ref) return null
  const device = await getAgentDevice(ref.userId, ref.deviceId)

  if (
    !device?.box?.sandboxId ||
    device.cloudWork ||
    (await isDevicePresent(ref.userId, ref.deviceId))
  )
    return null

  return { device, pauseAfterMs: await pauseLimit(device.box, Date.now()) }
}
