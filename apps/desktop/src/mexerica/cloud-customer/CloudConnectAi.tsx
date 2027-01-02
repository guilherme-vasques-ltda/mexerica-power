import { RUNTIME_INSTANCES_CHANGED, useRuntimeInstances } from '../../hooks/useRuntimeInstances'
import { t } from '../../i18n'
import { canManage } from '../../views/settings/agentPresentation'
import { canAddAgent } from '../../views/settings/boxAgentSlots'
import { NewAgentMenu } from '../../views/settings/BoxParts'
import { boxAgents, boxPollMs, boxState } from '../../views/settings/boxPresentation'
import { useAgentDevices } from '../../views/settings/useAgentDevices'
import { useAgentSetup } from '../computers/useAgentSetup'

import { isConnectedAi } from './connected-ai'

import type { ReactNode } from 'react'

/** What a bought computer still needs: an AI of the person's own. Gone once one is connected. */
export function CloudConnectAi({
  teamId,
  deviceIds,
  children,
}: {
  teamId: string
  deviceIds: string[]
  /** The buttons that open the computers. */
  children: ReactNode
}) {
  const { instances, loading, error } = useRuntimeInstances(teamId)
  const { list, reload } = useAgentDevices((next) => boxPollMs(next.devices, false), teamId, {
    teamId,
  })
  const setup = useAgentSetup(teamId, () => {
    reload()
    window.dispatchEvent(new Event(RUNTIME_INSTANCES_CHANGED))
  })
  const devices = list?.devices.filter(({ deviceId }) => deviceIds.includes(deviceId)) ?? []
  const connected = devices.some(({ deviceId }) =>
    boxAgents(deviceId, instances).some(isConnectedAi),
  )
  const device =
    loading || error || connected
      ? undefined
      : devices.find((item) => canAddAgent(boxState(item), canManage(item)))
  const agents = device ? boxAgents(device.deviceId, instances) : []

  return (
    <>
      {device && (
        <div className="mt-4 border-t border-subtle pt-3">
          <h3 className="text-[14px] font-semibold text-main">{t('Connect an AI to finish')}</h3>
          <p className="mt-1 text-[13px] text-secondary">
            {t(
              'This plan includes the computer, without AI. Connect your own account or key so your Agents can work.',
            )}
          </p>
        </div>
      )}
      <div className="mt-3 flex flex-wrap gap-2">
        {device && (
          <NewAgentMenu
            device={device}
            agents={agents}
            busy={false}
            here={false}
            callout={t('Connect an AI|cloud plan')}
            onAdd={(provider) => setup.add(device, agents, provider)}
          />
        )}
        {children}
      </div>
      {setup.dialog}
    </>
  )
}
