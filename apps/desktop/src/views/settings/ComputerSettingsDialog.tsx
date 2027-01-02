// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
/* eslint-disable max-lines -- the file was at the limit; the upstream update adds its lines */
import { FolderOpen } from 'lucide-react'
import { useState } from 'react'

import { api } from '../../api'
import { Modal } from '../../components/Modal'
import { Button } from '../../components/ui/button'
import { MenuItem } from '../../components/ui/menu'
import { Switch } from '../../components/ui/Switch'
import { toast } from '../../components/ui/toast'
import { useLocalRuntimeState } from '../../hooks/useLocalRuntimeState'
import { useThisComputer } from '../../hooks/useThisComputer'
import { t } from '../../i18n'
import { BoxIdleCard } from '../../mexerica/computers/BoxIdle'
import { ComputerFreedomCard } from '../../mexerica/computers/ComputerFreedomCard'
import { LocalPortsPanel } from '../../mexerica/computers/LocalPortsPanel'
import { MemoryLimitCard } from '../../mexerica/machine-memory/MemoryLimitCard'
import { TerminalKeySetting } from '../../mexerica/terminal-key/TerminalKeySetting'
import { TerminalLinksSetting } from '../../mexerica/terminal-links/TerminalLinksSetting'

import { OpenAtLoginSettings } from './OpenAtLoginSettings'
import { SleepPreventionSettings } from './SleepPreventionSettings'

import type { AgentDevice } from '../../api'

/** The ⋯ menu's way into a computer's settings; shown once it has reported some, to whoever manages it. */
export function ComputerSettingsMenuItem({
  device,
  onOpen,
}: {
  device: AgentDevice
  onOpen: () => void
}) {
  if (
    device.autoInstall === undefined &&
    device.memoryProtection === undefined &&
    !device.memoryLimitAdjustable &&
    !device.box?.idle
  )
    return null

  return <MenuItem onClick={onOpen}>{t('Settings…')}</MenuItem>
}

const CARD = 'rounded-lg border border-line-control/70 bg-surface'

/** Where this computer's local agents keep their files. */
function WorkspaceFolder() {
  const workspace = useLocalRuntimeState()?.workspace

  if (!workspace) return null

  return (
    <div className={`${CARD} flex items-center justify-between gap-4 px-4 py-3`}>
      <div className="min-w-0">
        <div className="text-[13px] text-main">{t('Workspace folder')}</div>
        <div className="truncate text-[12px] text-tertiary" title={workspace}>
          {workspace}
        </div>
      </div>
      <Button variant="ghost" size="sm" onClick={() => void api.localRuntimeOpenWorkspace()}>
        <FolderOpen strokeWidth={1.5} className="mr-1.5 h-3.5 w-3.5" />
        {t('Open')}
      </Button>
    </div>
  )
}

function ComputerSwitchCard({
  title,
  description,
  checked,
  online,
  saving,
  onChange,
}: {
  title: string
  description: string
  checked: boolean
  online: boolean
  saving: boolean
  onChange: (next: boolean) => void
}) {
  return (
    <div className={`${CARD} flex items-start justify-between gap-4 px-4 py-3.5`}>
      <div className="min-w-0">
        <div className="text-[13px] text-main">{title}</div>
        <p className="mt-0.5 text-[12px] text-tertiary">{description}</p>
        {!online && (
          <p className="mt-1.5 text-[12px] text-tertiary">
            {t('This computer is offline. It shows the last setting it reported.')}
          </p>
        )}
      </div>
      <Switch checked={checked} disabled={!online || saving} label={title} onChange={onChange} />
    </div>
  )
}

function MemoryProtectionCard({
  value,
  online,
  saving,
  onChange,
}: {
  value: { enabled: boolean; stopDocker: boolean }
  online: boolean
  saving: boolean
  onChange: (next: { enabled: boolean; stopDocker: boolean }) => void
}) {
  return (
    <div className={`${CARD} space-y-3 px-4 py-3.5`}>
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0">
          <div className="text-[13px] text-main">{t('Protect against low memory')}</div>
          <p className="mt-0.5 text-[12px] text-tertiary">
            {t(
              'Above 80% memory, stop idle runtimes (they resume on the next message). Above 90%, stop processes they started. Above 95%, stop the largest conversation, one at a time; the Agent goes on by itself later.',
            )}
          </p>
        </div>
        <Switch
          checked={value.enabled}
          disabled={!online || saving}
          label={t('Protect against low memory')}
          onChange={(enabled) => onChange({ ...value, enabled })}
        />
      </div>
      {value.enabled && (
        <div className="flex items-start justify-between gap-4 border-t border-line-control/50 pt-3">
          <div className="min-w-0">
            <div className="text-[12px] text-main">
              {t('Also stop all Docker containers above 90%')}
            </div>
            <p className="mt-0.5 text-[12px] text-tertiary">
              {t(
                'Stops every running Docker container on this computer, including containers you started yourself.',
              )}
            </p>
          </div>
          <Switch
            checked={value.stopDocker}
            disabled={!online || saving}
            label={t('Also stop all Docker containers above 90%')}
            onChange={(stopDocker) => onChange({ ...value, stopDocker })}
          />
        </div>
      )}
      {!online && (
        <p className="text-[12px] text-tertiary">
          {t('This computer is offline. It shows the last setting it reported.')}
        </p>
      )}
    </div>
  )
}

/**
 * A computer's own settings. Its remote switches are kept on the computer, so they change only
 * while online and show the last reported value offline. On the computer itself it also holds
 * local-only settings: opening at login, staying awake and its workspace folder.
 */
export function ComputerSettingsDialog({
  open,
  device,
  teamId,
  onClose,
  onChanged,
}: {
  /** Kept mounted while closed, so the modal's close transition plays; each opening is a new
   *  instance (useComputerSettings), so the switch starts from what the computer reported. */
  open: boolean
  device: AgentDevice
  teamId: string
  onClose: () => void
  onChanged: () => void
}) {
  const [autoInstall, setAutoInstall] = useState(device.autoInstall !== false)
  const [savingAutoInstall, setSavingAutoInstall] = useState(false)
  const [memoryProtection, setMemoryProtection] = useState(
    device.memoryProtection ?? { enabled: true, stopDocker: false },
  )
  const [savingMemoryProtection, setSavingMemoryProtection] = useState(false)
  const [accessState, setAccessState] = useState({
    screen: device.computerAccess?.screen === true,
    apps: device.computerAccess?.apps === true,
    terminal: device.computerAccess?.terminal === true,
  })
  const [savingAccess, setSavingAccess] = useState(false)
  const canManageAccess = device.access === 'manage' || device.access === 'owner'

  async function changeAccess(kind: 'screen' | 'apps' | 'terminal', next: boolean) {
    setSavingAccess(true)
    try {
      const saved = await api.deviceSetComputerAccess(device.deviceId, teamId, { [kind]: next })

      setAccessState(saved)
      onChanged()
    } catch (err) {
      toast.apiError(t('Could not change computer access'), err)
    } finally {
      setSavingAccess(false)
    }
  }
  const here = useThisComputer()?.deviceId === device.deviceId

  async function changeAutoInstall(next: boolean) {
    setSavingAutoInstall(true)
    try {
      setAutoInstall((await api.deviceSetAutoInstall(device.deviceId, teamId, next)).enabled)
      onChanged()
    } catch (err) {
      toast.apiError(t('Could not change automatic updates'), err)
    } finally {
      setSavingAutoInstall(false)
    }
  }

  async function changeMemoryProtection(next: { enabled: boolean; stopDocker: boolean }) {
    setSavingMemoryProtection(true)
    try {
      setMemoryProtection(await api.deviceSetMemoryProtection(device.deviceId, teamId, next))
      onChanged()
    } catch (err) {
      toast.apiError(t('Could not change memory protection'), err)
    } finally {
      setSavingMemoryProtection(false)
    }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={t('Computer settings')}
      description={device.label}
      footer={
        <div className="flex justify-end px-5 py-3">
          <Button size="sm" onClick={onClose}>
            {t('Done')}
          </Button>
        </div>
      }
    >
      <div className="space-y-3 p-5">
        {here && <OpenAtLoginSettings />}
        {device.autoInstall !== undefined && (
          <ComputerSwitchCard
            title={t('Install updates automatically')}
            description={t(
              'Update Nuphos on this computer to the newest release when nothing is running on it. The update restarts Nuphos on it.',
            )}
            checked={autoInstall}
            online={Boolean(device.online)}
            saving={savingAutoInstall}
            onChange={(next) => void changeAutoInstall(next)}
          />
        )}
        {device.memoryProtection !== undefined && (
          <MemoryProtectionCard
            value={memoryProtection}
            online={Boolean(device.online)}
            saving={savingMemoryProtection}
            onChange={(next) => void changeMemoryProtection(next)}
          />
        )}
        <MemoryLimitCard device={device} teamId={teamId} />
        <BoxIdleCard device={device} teamId={teamId} onChanged={onChanged} />
        {canManageAccess && (
          <div className={`${CARD} space-y-4 px-4 py-3.5`}>
            <div>
              <div className="text-[13px] text-main">
                {t('What the bot may do on this computer without asking')}
              </div>
              <p className="mt-0.5 text-[12px] text-tertiary">
                {t(
                  'On by default on your own computer, off on a team computer. What you turn on here, the bot does by itself while you are away; anything off asks you in the chat first, and nothing runs without your answer.',
                )}
              </p>
            </div>
            {[
              {
                kind: 'screen' as const,
                title: t('See the screen'),
                body: t(
                  'The bot can look at what is on this screen and read windows. Screenshots can carry what is on screen back to the chat.',
                ),
              },
              {
                kind: 'apps' as const,
                title: t('Open and use apps'),
                body: t(
                  'The bot can click and type in apps on this computer. It can act in your name in whatever is open.',
                ),
              },
              {
                kind: 'terminal' as const,
                title: t('Use the terminal'),
                body: t(
                  'The bot can run commands in a terminal on this computer. A command can read, change or delete files.',
                ),
              },
            ].map((row) => (
              <div key={row.kind} className="flex items-start justify-between gap-4">
                <div className="min-w-0">
                  <div className="text-[13px] text-main">{row.title}</div>
                  <p className="mt-0.5 text-[12px] text-tertiary">{row.body}</p>
                </div>
                <Switch
                  checked={accessState[row.kind]}
                  disabled={!device.online || savingAccess}
                  label={row.title}
                  onChange={(next) => void changeAccess(row.kind, next)}
                />
              </div>
            ))}
            <p className="text-[12px] text-tertiary">
              {t(
                'While you hold this screen from your phone, the bot pauses. Stopping a turn cuts its access on this computer at once.',
              )}
            </p>
          </div>
        )}
        {here && canManageAccess && !device.box && <ComputerFreedomCard />}
        {here && (
          <>
            <SleepPreventionSettings />
            <TerminalLinksSetting />
            <TerminalKeySetting />
            <WorkspaceFolder />
            {open && <LocalPortsPanel />}
          </>
        )}
      </div>
    </Modal>
  )
}
