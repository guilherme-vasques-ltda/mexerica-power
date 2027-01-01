// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { Ellipsis } from 'lucide-react'
import { useState } from 'react'

import { api } from '../../api'
import { ConfirmDialog } from '../../components/ConfirmDialog'
import { Button } from '../../components/ui/button'
import { InlineRename } from '../../components/ui/inline-rename'
import { Menu, MenuContent, MenuItem, MenuSeparator, MenuTrigger } from '../../components/ui/menu'
import { toast } from '../../components/ui/toast'
import { RUNTIME_INSTANCES_CHANGED } from '../../hooks/useRuntimeInstances'
import { useThisComputerConnection } from '../../hooks/useThisComputer'
import { t } from '../../i18n'
import { hasComputer } from '../../mexerica/computer/here'
import { boxWakeLabel } from '../../mexerica/computers/box-wake-phase'
import { BoxUnsent } from '../../mexerica/computers/BoxUnsent'
import { BoxWakeRetry } from '../../mexerica/computers/BoxWake'
import { resumeFollowed } from '../../mexerica/computers/box-wake-resume'
import {
  ComputerName,
  ComputerReadings,
  ComputerRuntimes,
  ComputerStatus,
} from '../../mexerica/computers/ComputerDetails'
import { useBoxWakePhase } from '../../mexerica/computers/useBoxWakePhase'

import { useAddToVault } from './AddToVault'
import { canManage, newAgentAction } from './agentPresentation'
import { BoxAccessDialog } from './BoxAccessDialog'
import { BoxAgentSetup } from './BoxAgentSetup'
import { askToAdd, canAddAgent } from './boxAgentSlots'
import { copyUid } from './boxCopyUid'
import { deleteBox, showReaderBlock } from './boxDelete'
import { BoxHostUpdate } from './BoxHostUpdate'
import { AccessHint, MachineLine, OwnerLine, ResumeButton, ShareButton } from './BoxParts'
import { openBoxPaywall } from './boxPaywallStore'
import { BOX_BADGE, boxActions, boxState } from './boxPresentation'
import { boxRestartOf } from './boxRestartPresentation'
import { boxRestarts, useBoxRestart } from './boxRestartStore'
import { openDesktop } from './computerDesktop'
import { ComputerNotices } from './ComputerNotices'
import { LocalAgentShareDialog } from './LocalAgentShareDialog'
import { removal } from './removalPresentation'
import { RuntimeLoginDialog } from './RuntimeLoginDialog'
import { computerBadge } from './thisComputerPresentation'
import { useComputerOwner } from './useComputerOwner'
import { useComputerSettings } from './useComputerSettings'
import { useComputerUpdate } from './useComputerUpdate'

import type { AgentDevice } from '../../api'
import type { LocalAgentProvider } from '../../api/device-types'
import type { RuntimeInstance } from '../../types/runtime'
import { friendlyComputerName } from '../../mexerica/computers/computer-name'

/** One machine in the Boxes list: its state, its agents and what can be done to it. */
export function BoxRow({
  thisComputer,
  boxAvailable,
  teamId,
  device,
  agents,
  onSelect,
  onChanged,
}: {
  thisComputer: boolean
  boxAvailable: boolean
  teamId: string
  device: AgentDevice
  agents: RuntimeInstance[]
  onSelect: (runtimeId: string) => void
  onChanged: () => void
}) {
  const [busy, setBusy] = useState(false)
  const [signingIn, setSigningIn] = useState<string | null>(null)
  const [adding, setAdding] = useState<LocalAgentProvider | null>(null)
  const signingInAgent = agents.find((agent) => agent.id === signingIn)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [renaming, setRenaming] = useState(false)
  const [sharing, setSharing] = useState(false)
  const state = boxState(device)
  // A host restarting at the user's request is away on purpose: follow it, not offer Resume.
  const restart = boxRestartOf(useBoxRestart(device.deviceId), device)
  const wake = useBoxWakePhase(restart)
  const cloud = device.box !== undefined
  const AccessDialog = cloud ? BoxAccessDialog : LocalAgentShareDialog
  const manage = canManage(device)
  const owner = useComputerOwner(teamId, device)
  // Another of the viewer's own computers, a Box too, whose host opens its screen.
  const screen = thisComputer ? undefined : device.desktopRuntimeId
  const remove = removal(device)
  const badge = computerBadge(state, useThisComputerConnection(thisComputer))
  const actions = cloud && !restart ? boxActions(state) : { pause: false, resume: false }
  const act = (
    title: string,
    call: (deviceId: string, teamId: string) => Promise<unknown>,
    fallback?: string,
  ) => run(title, () => call(device.deviceId, teamId), fallback)
  const changed = () => {
    onChanged()
    window.dispatchEvent(new Event(RUNTIME_INSTANCES_CHANGED))
  }
  const computerSettings = useComputerSettings(device, teamId, changed)
  const addToVault = useAddToVault(device, teamId)
  const run = async (title: string, action: () => Promise<unknown>, fallback?: string) => {
    setBusy(true)
    try {
      await action()
      changed()
    } catch (error) {
      if (cloud && showReaderBlock(error, () => setConfirmDelete(true))) return
      if (!openBoxPaywall(teamId, error, () => void run(title, action, fallback)))
        toast.apiError(title, error, fallback === undefined ? undefined : { fallback })
    } finally {
      setBusy(false)
    }
  }

  // The host takes a while to join after the machine starts; the card follows it from the click.
  const resume = () =>
    act(t('Could not resume computer'), (deviceId, team) =>
      resumeFollowed(deviceId, team, () => api.boxResume(deviceId, team)),
    )

  const addAgent = (provider: LocalAgentProvider) => {
    const action = newAgentAction(agents, provider)

    if ('signIn' in action) return setSigningIn(action.signIn)
    setAdding(provider)
  }

  const dim = state === 'paused' || state === 'stopped'
  const settingUp = state === 'creating' || state === 'connecting'
  const metricsStatus = settingUp ? state : device.metricsStatus
  const away = !restart && (state === 'paused' || state === 'hostOffline')
  const hostAgent = cloud && manage && state === 'running' && !restart ? agents[0]?.id : undefined
  const running = state === 'running' && !restart
  const hostUpdate = useComputerUpdate(teamId, device, { cloud, thisComputer, running, hostAgent })
  const updateVersion = hostUpdate.version
  const [confirmUpdate, setConfirmUpdate] = useState(false)
  const update = () =>
    act(t('Could not update computer'), async (deviceId, team) => {
      await hostUpdate.request(deviceId, team)
      boxRestarts.start(deviceId, team, 'update', device.lastSeenAt)
    })

  return (
    <li className="min-w-0 rounded-xl border border-line-control/60 bg-surface">
      <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2 px-4 py-3">
        <div className="min-w-0 flex-[1_1_13rem] space-y-1">
          <ComputerName here={thisComputer}>
            <InlineRename
              value={friendlyComputerName(device.label)}
              canEdit={manage}
              editing={renaming}
              onEditingChange={setRenaming}
              ariaLabel={t('Computer name')}
              maxLength={200}
              errorTitle={t('Could not rename computer')}
              className="max-w-full focus-visible:outline-line-focus"
              // This computer keeps its name locally and re-registers with it, so rename it there.
              onSave={async (label) => {
                await (thisComputer
                  ? api.deviceSetLabel(label)
                  : api.boxRename(device.deviceId, teamId, label))
                changed()
              }}
            />
          </ComputerName>
          <div className="flex flex-wrap items-center gap-x-1.5 gap-y-1 text-xs text-secondary">
            <ComputerStatus
              live={badge.tone === 'online'}
              restarting={restart !== undefined && wake !== 'failed'}
            >
              {restart && wake ? boxWakeLabel(restart.kind, wake) : badge.label}
            </ComputerStatus>
            <MachineLine device={device} dim={dim} live={badge !== BOX_BADGE[state]} />
            <AccessHint device={device} />
            {updateVersion !== undefined && (
              <BoxHostUpdate
                confirm={hostUpdate.confirm(updateVersion, device.label)}
                version={updateVersion}
                busy={busy}
                confirming={confirmUpdate}
                onConfirmingChange={setConfirmUpdate}
                onUpdate={update}
              />
            )}
          </div>
          <OwnerLine device={device} owner={owner} />
        </div>
        {manage && (
          <div className="flex max-w-full items-center gap-1">
            <ShareButton disabled={busy} onClick={() => setSharing(true)} />
            <Menu>
              <MenuTrigger
                aria-label={t('Manage {name}', { name: device.label })}
                disabled={busy}
                render={<Button size="icon-sm" variant="ghost" />}
              >
                <Ellipsis className="h-4 w-4" />
              </MenuTrigger>
              <MenuContent align="end">
                {screen && hasComputer() && (
                  <MenuItem onClick={() => openDesktop(device.deviceId, teamId, screen, cloud)}>
                    {t('Open desktop')}
                  </MenuItem>
                )}
                {hostUpdate.label && (
                  <MenuItem
                    disabled={updateVersion === undefined}
                    onClick={() => setConfirmUpdate(true)}
                  >
                    {hostUpdate.label}
                  </MenuItem>
                )}
                {computerSettings.menuItem}
                {!thisComputer && hasComputer() && addToVault.menuItem}
                <MenuItem onClick={() => setRenaming(true)}>{t('Rename')}</MenuItem>
                <MenuItem onClick={() => void copyUid(device)}>{t('Copy UID')}</MenuItem>
                <MenuItem onClick={() => setSharing(true)}>{t('Manage access…')}</MenuItem>
                {boxAvailable && actions.resume && (
                  <MenuItem onClick={() => void resume()}>
                    {state === 'error' ? t('Retry') : t('Resume')}
                  </MenuItem>
                )}
                {actions.pause && (
                  <MenuItem onClick={() => void act(t('Could not pause computer'), api.boxPause)}>
                    {t('Pause')}
                  </MenuItem>
                )}
                {remove.allowed && (
                  <>
                    <MenuSeparator />
                    <MenuItem destructive onClick={() => setConfirmDelete(true)}>
                      {remove.action}
                    </MenuItem>
                  </>
                )}
              </MenuContent>
            </Menu>
          </div>
        )}
      </div>
      <ComputerReadings device={device} metricsStatus={restart ? 'connecting' : metricsStatus} />
      <ComputerRuntimes
        device={device}
        agents={agents}
        starting={settingUp || restart !== undefined}
        away={away}
        dim={dim}
        busy={busy}
        here={thisComputer}
        onSelect={onSelect}
        onAdd={addAgent}
        canAdd={canAddAgent(state, manage)}
        ask={askToAdd(state, manage, owner)}
      />
      <div className="border-t border-line-control/60 px-4 pb-3 empty:hidden">
        <ComputerNotices teamId={teamId} device={device} here={thisComputer} running={running} />
        {boxAvailable && manage && away && (
          <ResumeButton busy={busy} onClick={() => void resume()} />
        )}
        {boxAvailable && manage && wake === 'failed' && (
          <BoxWakeRetry busy={busy} onClick={() => void resume()} />
        )}
      </div>
      {adding && (
        <BoxAgentSetup
          teamId={teamId}
          device={device}
          provider={adding}
          agents={agents}
          onDone={(runtimeId) => {
            setAdding(null)
            changed()
            if (runtimeId) onSelect(runtimeId)
          }}
        />
      )}
      {signingInAgent && (
        <RuntimeLoginDialog
          teamId={teamId}
          instance={signingInAgent}
          onClose={() => {
            setSigningIn(null)
            changed()
          }}
        />
      )}
      {computerSettings.dialog}
      {addToVault.dialog}
      {sharing && (
        <AccessDialog
          teamId={teamId}
          device={device}
          onClose={() => setSharing(false)}
          onSaved={changed}
        />
      )}
      <ConfirmDialog
        open={confirmDelete}
        title={remove.title}
        description={
          cloud && confirmDelete ? (
            <>
              <BoxUnsent deviceId={device.deviceId} teamId={teamId} />
              <span className="mt-2 block">{remove.description}</span>
            </>
          ) : (
            remove.description
          )
        }
        destructive
        confirmLabel={remove.confirm}
        onConfirm={() =>
          act(remove.error, cloud ? deleteBox(device.label) : api.deviceRemove, remove.fallback)
        }
        onClose={() => setConfirmDelete(false)}
      />
    </li>
  )
}
