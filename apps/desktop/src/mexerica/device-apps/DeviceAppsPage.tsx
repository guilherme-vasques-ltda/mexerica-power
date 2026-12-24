import { useState } from 'react'

import { Button } from '../../components/ui/button'
import { useCurrentUser } from '../../hooks/useCurrentUser'
import { t } from '../../i18n'
import { requestSettingsSection } from '../settings-link/openSettings'

import { ComputerApps } from './ComputerApps'
import { ComputerList, PhoneList } from './ComputerList'
import { chosenComputer, HERE, isPhone, otherComputerChoices } from './computers'
import { LookupStatus } from './LookupStatus'
import { macApps } from './model'
import { useDeviceAppGrants, useDeviceAppsCapabilities, useOwnDevices, useThisMac } from './state'
import { useEligibleBots } from './use-eligible-bots'

import type { Computer } from './computers'
import type { DeviceAppsCapabilities } from './contract'

/**
 * Which Bots may use the apps of each of the person's computers: one computer, one app, then the
 * Bots. The Catalog and Settings show this same screen.
 */
export function DeviceAppsPage({ teamId }: { teamId: string }) {
  const userId = useCurrentUser()?.id
  const capabilities = useDeviceAppsCapabilities()

  if (!userId) return null

  return (
    <section
      aria-labelledby="mexerica-device-apps"
      data-testid="device-apps-page"
      className="space-y-5 text-[13px] text-secondary"
    >
      <header>
        <h2 id="mexerica-device-apps" className="text-[16px] font-semibold text-main">
          {t('Device apps')}
        </h2>
        <p className="mt-1 text-[12.5px] leading-snug">
          {t(
            'Choose which of your Bots can use the apps on each of your computers. It works only in your private chat with the Bot.',
          )}
        </p>
      </header>
      {!capabilities.isSuccess ? (
        <LookupStatus query={capabilities} error={t('Could not load app access.')} />
      ) : capabilities.data.apps.length === 0 ? (
        <p role="status">{t('Device apps are not available on this server.')}</p>
      ) : (
        <Devices
          key={JSON.stringify([userId, teamId])}
          teamId={teamId}
          userId={userId}
          capabilities={capabilities.data}
        />
      )}
    </section>
  )
}

function Devices({
  teamId,
  userId,
  capabilities,
}: {
  teamId: string
  userId: string
  capabilities: DeviceAppsCapabilities
}) {
  const [picked, setPicked] = useState('')
  const thisMac = useThisMac(true)
  const devices = useOwnDevices(teamId, capabilities)
  const { query: botList, bots } = useEligibleBots(teamId, userId, true)
  const grants = useDeviceAppGrants(teamId, true)
  const listed = devices.isSuccess ? devices.data : []
  const mac = thisMac.data && 'apps' in thisMac.data ? thisMac.data : null
  const here: Computer = {
    key: HERE,
    ...(mac ? { deviceId: mac.deviceId } : {}),
    name: mac ? t('This Mac') : t('This computer'),
    online: true,
    generic: false,
    noApps: thisMac.data ? !mac : false,
  }
  const others = otherComputerChoices(listed)
  const computers = [here, ...others]
  const phones = listed.filter(isPhone)
  const chosen = chosenComputer(computers, picked) ?? here

  return (
    <>
      <section className="space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="font-medium text-main">{t('Computers')}</h3>
          {devices.fetchStatus !== 'idle' || devices.isFetched ? (
            <Button
              type="button"
              size="sm"
              variant="ghost"
              disabled={devices.isFetching}
              onClick={() => void devices.refetch()}
            >
              {t('Refresh')}
            </Button>
          ) : null}
        </div>
        <ComputerList computers={computers} value={chosen.key} onChange={setPicked} />
        {(devices.isFetching || devices.isError) && (
          <LookupStatus
            query={{
              isError: devices.isError && !devices.isFetching,
              isPending: devices.isFetching,
              refetch: devices.refetch,
            }}
            error={t('Could not load devices.')}
          />
        )}
        {others.some(({ generic }) => generic) && (
          <p className="flex flex-wrap items-center gap-x-1 text-[12.5px] leading-snug">
            {t('A computer without a name of its own shows only its model.')}
            <Button
              type="button"
              size="xs"
              variant="ghost"
              onClick={() => requestSettingsSection('workspace.computers')}
            >
              {t('Rename')}
            </Button>
          </p>
        )}
      </section>
      <ComputerApps
        key={chosen.key}
        teamId={teamId}
        computer={chosen}
        thisMac={thisMac}
        asksOthers={capabilities.deviceStatus !== undefined}
        offers={macApps(capabilities)}
        botList={botList}
        bots={bots}
        grants={grants}
      />
      {phones.length > 0 && <PhoneList phones={phones} />}
    </>
  )
}
