import { t } from '../../i18n'

import { RUNTIME_INSTANCES_CHANGED } from '../../hooks/useRuntimeInstances'
import { canManage } from '../../views/settings/agentPresentation'
import { canAddAgent } from '../../views/settings/boxAgentSlots'
import { boxState } from '../../views/settings/boxPresentation'

import { ComputerName, ComputerReadings, ComputerRuntimes, ComputerStatus } from './ComputerDetails'
import { friendlyComputerName } from './computer-name'
import { useAgentSetup } from './useAgentSetup'

import type { AgentDevice } from '../../api/device-types'
import type { RuntimeInstance } from '../../types/runtime'

export function CloudComputerRow({
  teamId,
  device,
  agents,
  onSelect,
  onChanged,
  isOpenTarget = false,
}: {
  teamId: string
  device: AgentDevice
  agents: RuntimeInstance[]
  onSelect: (runtimeId: string) => void
  onChanged: () => void
  isOpenTarget?: boolean
}) {
  const suspended = device.box?.suspended === true
  const online = !suspended && device.box?.state === 'running' && device.online === true
  const setup = useAgentSetup(teamId, (runtimeId) => {
    onChanged()
    window.dispatchEvent(new Event(RUNTIME_INSTANCES_CHANGED))
    if (runtimeId) onSelect(runtimeId)
  })

  return (
    <li
      data-cloud-device-id={device.deviceId}
      tabIndex={-1}
      className={`min-w-0 rounded-xl border border-line-control/60 bg-surface ${isOpenTarget ? 'ring-2 ring-primary/50' : ''}`}
    >
      <div className="space-y-1 px-4 py-3">
        <ComputerName here={false}>{friendlyComputerName(device.label)}</ComputerName>
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-secondary">
          <span>Mexerica Cloud</span>
          <ComputerStatus live={online} restarting={false}>
            {suspended ? t('Suspended') : online ? t('Online') : t('Offline')}
          </ComputerStatus>
        </div>
      </div>
      {online && (
        <>
          <ComputerReadings device={device} metricsStatus={device.metricsStatus} />
          <ComputerRuntimes
            device={device}
            agents={agents}
            starting={false}
            away={false}
            dim={false}
            busy={false}
            here={false}
            onSelect={onSelect}
            onAdd={(provider) => setup.add(device, agents, provider)}
            canAdd={canAddAgent(boxState(device), canManage(device))}
          />
        </>
      )}
      {setup.dialog}
    </li>
  )
}
