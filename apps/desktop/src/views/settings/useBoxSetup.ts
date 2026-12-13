// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { useEffect } from 'react'

import { RUNTIME_INSTANCES_CHANGED, useRuntimeInstances } from '../../hooks/useRuntimeInstances'

import { BOX_CREATING_POLL_MS, boxAgents, boxSetupPhase } from './boxPresentation'
import { useAgentDevices } from './useAgentDevices'

/**
 * Waits for the Box's agents to join the team. `deviceId` is the Box this flow made,
 * owned by the caller so it survives going back a step.
 */
export function useBoxSetup(teamId: string, deviceId: string | null) {
  const { instances } = useRuntimeInstances(teamId)
  const agents = deviceId ? boxAgents(deviceId, instances) : []
  const { list } = useAgentDevices(
    (next) =>
      boxSetupPhase(deviceId, next.devices, agents) === 'starting' ? BOX_CREATING_POLL_MS : 0,
    deviceId ?? '',
    { teamId },
  )
  const devices = deviceId ? (list?.devices ?? null) : null
  const phase = boxSetupPhase(deviceId, devices, agents)
  const joined = devices?.some((device) => device.deviceId === deviceId && device.online)
  // The names already taken, for the next Box's default name.
  const labels = (list?.devices ?? []).map((device) => device.label)

  // The team's list refreshes every 10 s on its own; ask now once the Box's agent connects.
  useEffect(() => {
    if (joined) window.dispatchEvent(new Event(RUNTIME_INSTANCES_CHANGED))
  }, [joined])

  return { phase, agents, labels }
}
