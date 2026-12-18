import { useState } from 'react'

import { WINDOWS_UNSUPPORTED_LOCAL_AGENT_PROVIDERS } from '../../api/local-agent-providers'
import { AgentProviderIcon } from '../../components/agent/panel/icons'
import { Button } from '../../components/ui/button'
import { useLocalRuntimeState } from '../../hooks/useLocalRuntimeState'
import { RUNTIME_INSTANCES_CHANGED, useRuntimeInstances } from '../../hooks/useRuntimeInstances'
import { t } from '../../i18n'
import { isThisComputer } from '../../lib/agentName'
import { canManage, newAgentAction } from '../../views/settings/agentPresentation'
import { BoxAgentSetup } from '../../views/settings/BoxAgentSetup'
import { RuntimeLoginDialog } from '../../views/settings/RuntimeLoginDialog'
import { useAgentDevices } from '../../views/settings/useAgentDevices'
import { programName } from '../ai-for-bots/model'

import { PLAN_PROGRAMS } from './planPrograms'
import { useLegacyAiLinks } from './state'

import type { PlanProgram as Program } from './planPrograms'
import type { AgentDevice, LocalRuntimeState } from '../../api/device-types'
import type { ThisComputer } from '../../lib/agentName'
import type { RuntimeInstance } from '../../types/runtime'

/** The subscription programs of this computer; `connected` lists only those already signed in. */
export function PlanRuntimeCards({
  teamId,
  programs = PLAN_PROGRAMS,
  connected = false,
}: {
  teamId?: string
  programs?: readonly Program[]
  connected?: boolean
}) {
  const local = useLocalRuntimeState()

  if (!teamId || !local?.userId || !local.deviceId)
    return connected ? null : (
      <PlanList programs={programs} status={() => ({ connected: false, available: false })} />
    )
  const here = { userId: local.userId, deviceId: local.deviceId }

  return (
    <LocalPlanRuntimeCards
      key={JSON.stringify([teamId, here.userId, here.deviceId])}
      {...{ teamId, here, local, programs, connected }}
    />
  )
}

function LocalPlanRuntimeCards({
  teamId,
  here,
  local,
  programs,
  connected: onlyConnected,
}: {
  teamId: string
  here: NonNullable<ThisComputer>
  local: LocalRuntimeState
  programs: readonly Program[]
  connected: boolean
}) {
  const { list, reload } = useAgentDevices(() => 5_000, teamId, { teamId })
  const { instances } = useRuntimeInstances(teamId)
  const { data: links } = useLegacyAiLinks()
  const device = list?.devices.find((row) =>
    isThisComputer(here, { userId: row.ownerUserId, deviceId: row.deviceId }),
  )
  const canConnect = Boolean(device?.online && canManage(device))
  const [opening, setOpening] = useState<{
    provider: Program
    device: AgentDevice
    signIn?: RuntimeInstance
  }>()
  const agents = instances.filter(
    (row) =>
      row.kind === 'local' &&
      row.status === 'active' &&
      !row.deletion &&
      !row.local?.shared &&
      !row.local?.box &&
      isThisComputer(here, { userId: row.local?.ownerUserId, deviceId: row.local?.deviceId }),
  )
  const accountAgents = agents.filter(
    (row) =>
      row.provider !== 'opencode' ||
      !row.local?.instanceId ||
      (links !== undefined && !links.some((link) => link.runtimeId === row.id)),
  )
  const status = (provider: Program) => {
    const installed = local.agents[provider]?.cli
    const connected =
      accountAgents.some(
        (row) =>
          row.provider === provider && !row.notReady && row.local?.online && row.local.signedIn,
      ) ||
      (provider !== 'opencode' &&
        local.connection === 'online' &&
        installed?.installed === true &&
        installed.loggedIn === true)

    return {
      connected,
      available:
        canConnect &&
        (device?.platform !== 'win32' ||
          !WINDOWS_UNSUPPORTED_LOCAL_AGENT_PROVIDERS.includes(provider)),
    }
  }
  const open = (provider: Program) => {
    if (!device || !status(provider).available) return
    const action = newAgentAction(accountAgents, provider)
    const signIn =
      accountAgents.find((row) => row.provider === provider && row.local?.signedIn === true) ??
      ('signIn' in action ? accountAgents.find((row) => row.id === action.signIn) : undefined)

    setOpening({ provider, device, signIn })
  }
  const done = () => {
    setOpening(undefined)
    reload()
    window.dispatchEvent(new Event(RUNTIME_INSTANCES_CHANGED))
  }

  return (
    <>
      {onlyConnected ? (
        <PlanList
          programs={programs.filter((item) => status(item).connected)}
          status={status}
          open={open}
          canConnect
        />
      ) : (
        <PlanList programs={programs} status={status} open={open} canConnect={canConnect} />
      )}
      {opening &&
        (opening.signIn ? (
          <RuntimeLoginDialog
            teamId={teamId}
            instance={opening.signIn}
            signedIn={opening.signIn.local?.signedIn === true}
            onClose={done}
          />
        ) : (
          <BoxAgentSetup
            teamId={teamId}
            device={opening.device}
            provider={opening.provider}
            agents={agents}
            onDone={done}
          />
        ))}
    </>
  )
}

function PlanList({
  programs,
  status,
  open,
  canConnect = false,
}: {
  programs: readonly Program[]
  status: (provider: Program) => { connected: boolean; available: boolean }
  open?: (provider: Program) => void
  canConnect?: boolean
}) {
  if (!programs.length) return null

  return (
    <div className="space-y-2">
      <ul
        className="grid grid-cols-[repeat(auto-fill,minmax(14rem,1fr))] gap-2"
        aria-label={t('Subscriptions')}
      >
        {programs.map((item) => {
          const { connected, available } = status(item)
          const name = programName(item)

          return (
            <li
              key={item}
              className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-line-control px-3 py-2"
            >
              <div className="flex min-w-0 items-center gap-2">
                <AgentProviderIcon provider={item} className="h-5 w-5 shrink-0 text-secondary" />
                <span className="min-w-0">
                  <span className="block text-[13px] font-medium text-main">{name}</span>
                  <span
                    className={`block text-xs ${connected ? 'text-success' : 'text-secondary'}`}
                  >
                    {connected ? t('Connected') : t('Not connected')}
                  </span>
                </span>
              </div>
              <Button
                size="sm"
                variant="secondary"
                type="button"
                aria-label={t('Connect {name}', { name })}
                disabled={!available}
                onClick={() => open?.(item)}
              >
                {connected ? t('Manage') : t('Sign in')}
              </Button>
            </li>
          )
        })}
      </ul>
      {!canConnect && <p className="text-xs text-secondary">{t('Connect this computer')}</p>}
    </div>
  )
}
