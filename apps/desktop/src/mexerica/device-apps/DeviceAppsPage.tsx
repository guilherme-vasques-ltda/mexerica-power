import { Smartphone } from 'lucide-react'
import { useState } from 'react'

import { Button } from '../../components/ui/button'
import { INLINE_LINK } from '../../components/ui/inline-link'
import { useCurrentUser } from '../../hooks/useCurrentUser'
import { t } from '../../i18n'
import { SectionHeader } from '../../views/settings/shared'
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
 * Bots. The Catalog and Settings show this same screen, each with the title of its own pages.
 */
export function DeviceAppsPage({ teamId, page = false }: { teamId: string; page?: boolean }) {
  const userId = useCurrentUser()?.id
  const capabilities = useDeviceAppsCapabilities()

  if (!userId) return null
  const title = t('Device apps')
  const description = t(
    'Choose which of your Bots can use the apps on each of your computers. It works only in your private chat with the Bot.',
  )

  return (
    <section
      aria-label={title}
      data-testid="device-apps-page"
      className="space-y-5 text-[13px] text-secondary"
    >
      {page ? (
        <header className="text-[14px]">
          <h1 className="flex items-center gap-2 text-2xl font-semibold text-main">
            <Smartphone aria-hidden="true" size={24} />
            {title}
          </h1>
          <p className="mt-2">{description}</p>
        </header>
      ) : (
        <SectionHeader title={title} description={description} />
      )}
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
  const thisMac = useThisMac()
  const devices = useOwnDevices(teamId, capabilities)
  const { query: botList, bots } = useEligibleBots(teamId, userId)
  const grants = useDeviceAppGrants(teamId)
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
  const isListed = computers.some(({ key }) => key === picked)
  /** A failed reading hides the one picked, and another must not take its place unasked. */
  const chosen =
    devices.isError && picked && !isListed ? undefined : (chosenComputer(computers, picked) ?? here)

  return (
    <>
      <section className="space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-[14px] font-semibold text-main">{t('Computers')}</h2>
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
        <ComputerList
          computers={computers}
          value={chosen?.key ?? ''}
          loading={devices.isFetching && !devices.isSuccess}
          onChange={setPicked}
        />
        {devices.isError && !devices.isFetching && (
          <LookupStatus query={devices} error={t('Could not load devices.')} />
        )}
        {others.some(({ generic }) => generic) && (
          <p className="text-[12.5px] leading-snug">
            {t('A computer without a name of its own shows only its model.')}{' '}
            <button
              type="button"
              className={`${INLINE_LINK} rounded outline-none focus-visible:ring-2 focus-visible:ring-line-focus`}
              onClick={() => requestSettingsSection('workspace.computers')}
            >
              {t('Rename')}
            </button>
          </p>
        )}
      </section>
      {chosen && (
        <ComputerApps
          key={chosen.key}
          teamId={teamId}
          computer={chosen}
          thisMac={thisMac}
          asksOthers={capabilities.deviceStatus !== undefined}
          listedAt={devices.dataUpdatedAt}
          offers={macApps(capabilities)}
          botList={botList}
          bots={bots}
          skyberga={capabilities.skybergaChat !== undefined}
          grants={grants}
        />
      )}
      {phones.length > 0 && <PhoneList phones={phones} />}
    </>
  )
}
