// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { useEffect, useRef } from 'react'

import { toast } from '../../components/ui/toast'
import { RUNTIME_INSTANCES_CHANGED } from '../../hooks/useRuntimeInstances'
import { useThisComputer } from '../../hooks/useThisComputer'
import { useWorkspaceTab } from '../../hooks/useWorkspaceTab'
import { t } from '../../i18n'
import { isThisComputer } from '../../lib/agentName'
import { CloudComputerRow } from '../../mexerica/computers/CloudComputerRow'
import { CloudBaseSection } from '../../mexerica/computers/CloudBaseSection'
import { CloudPreview } from '../../mexerica/computers/CloudPreview'
import { ComputerList } from '../../mexerica/computers/ComputerList'

import {
  BOX_METRICS_POLL_MS,
  boxAgents,
  boxPollMs,
  boxSetupFailed,
  vanishedBoxes,
} from './boxPresentation'
import { boxRestartEnded } from './boxRestartPresentation'
import { boxRestarts } from './boxRestartStore'
import { BoxRow } from './BoxRow'
import { PanelHeading } from './RuntimePanel'
import { useAdminName } from './useAdminName'
import { useAgentDevices } from './useAgentDevices'

import type { AgentDevice } from '../../api'
import type { CloudPreview as CloudFixture } from '../../mexerica/computers/cloud-preview-state'
import type { RuntimeInstance } from '../../types/runtime'

// Metrics change every reading without changing the runtime catalog.
function deviceConfiguration({
  metrics: _metrics,
  metricsStatus: _status,
  metricsReceivedAt: _received,
  ...device
}: AgentDevice) {
  return device
}

/** The registered computers available to the signed-in user, above the team's runtimes. */
export function BoxSection({
  teamId,
  instances,
  onSelect,
  canCreate,
  cloudFixture,
  openDeviceId,
  onOpenConversation,
}: {
  teamId: string
  /** Only the team's administrators add computers, from the page's Add computer; the backend enforces it. */
  canCreate: boolean
  instances: RuntimeInstance[]
  onSelect: (runtimeId: string) => void
  cloudFixture?: CloudFixture
  openDeviceId?: string | null
  onOpenConversation?: (sessionId: string) => void
}) {
  const thisComputer = useThisComputer()
  const previous = useRef<AgentDevice[]>([])
  const { isActive } = useWorkspaceTab()
  const {
    list,
    error: loadError,
    reload,
  } = useAgentDevices(
    // A restarting host comes back without the user acting.
    (next) => (boxRestarts.current().size ? BOX_METRICS_POLL_MS : boxPollMs(next.devices, false)),
    // A list is the team's: one taken before a team change never settles the new team's Boxes.
    teamId,
    {
      metrics: true,
      enabled: isActive,
      teamId,
    },
  )

  useEffect(() => {
    if (!list) return
    // The agents under each Box come from the runtime catalog: refresh it when the list changes.
    if (
      JSON.stringify(previous.current.map(deviceConfiguration)) !==
      JSON.stringify(list.devices.map(deviceConfiguration))
    )
      window.dispatchEvent(new Event(RUNTIME_INSTANCES_CHANGED))
    for (const device of vanishedBoxes(previous.current, list.devices)) {
      const { title, description } = boxSetupFailed(device.label)

      toast.error(title, description)
    }
    for (const { device, kind, outcome } of boxRestarts.settle(list.devices, teamId)) {
      const notice = device && boxRestartEnded(kind, outcome, device.label, !device.box)

      if (notice?.tone === 'error') toast.error(notice.title, notice.description)
      else if (notice) toast.success(notice.title, notice.description)
    }
    previous.current = list.devices
  }, [list, teamId])

  // A computer in the cloud is its Task's, and goes away with it; the person's base has its own row.
  const base = list?.devices.find((device) => device.cloud === 'base')
  const own = list?.devices.filter((device) => !device.cloud)
  const shownTarget = useRef<string | null>(null)

  // Once per visit: the list is read again while the page is open, and focus must not jump back.
  useEffect(() => {
    if (!openDeviceId || !list || shownTarget.current === openDeviceId) return
    const row = [...document.querySelectorAll<HTMLElement>('[data-cloud-device-id]')].find(
      (item) => item.dataset.cloudDeviceId === openDeviceId,
    )

    if (!row) return
    shownTarget.current = openDeviceId
    row.scrollIntoView({ block: 'center' })
    const target = row.querySelector<HTMLElement>('button') ?? row

    target.focus({ preventScroll: true })
  }, [list, openDeviceId])

  // Members cannot create a Box: say who can, where the button would be.
  const admin = useAdminName(teamId, !canCreate && Boolean(list?.boxAvailable))

  return (
    <section aria-label={t('Computers')} className="min-w-0">
      <PanelHeading
        title={t('Computers')}
        right={
          list?.boxAvailable &&
          !canCreate && (
            <span className="text-[11.5px] text-tertiary">
              {admin
                ? t('Ask {name} to rent a computer from Nuphos.', { name: admin })
                : t('Administrators rent computers from Nuphos.')}
            </span>
          )
        }
      />
      {cloudFixture && <CloudPreview key={teamId} {...cloudFixture} />}
      {base && <h3 className="mb-2 text-xs font-semibold text-secondary">{t('Your computers')}</h3>}
      <ComputerList error={loadError} onRetry={reload}>
        {own?.map((device) => {
          // One machine signed in with two accounts is listed once for each.
          const key = `${device.ownerUserId ?? ''}:${device.deviceId}`
          const agents = boxAgents(device.deviceId, instances)

          return device.box?.provider === 'stock' ? (
            <CloudComputerRow
              key={key}
              teamId={teamId}
              device={device}
              agents={agents}
              onSelect={onSelect}
              onChanged={reload}
              isOpenTarget={device.deviceId === openDeviceId}
            />
          ) : (
            <BoxRow
              boxAvailable={list?.boxAvailable === true || list?.boxTeamAccountOnly === true}
              thisComputer={isThisComputer(thisComputer, {
                userId: device.ownerUserId,
                deviceId: device.deviceId,
              })}
              key={key}
              teamId={teamId}
              device={device}
              agents={agents}
              onSelect={onSelect}
              onChanged={reload}
            />
          )
        })}
      </ComputerList>
      <CloudBaseSection
        teamId={teamId}
        device={base}
        onChanged={reload}
        onOpenConversation={onOpenConversation}
      />
    </section>
  )
}
