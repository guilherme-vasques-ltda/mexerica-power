import { Laptop, Smartphone } from 'lucide-react'
import { useId, useLayoutEffect, useRef, useState } from 'react'

import { Button } from '../../components/ui/button'
import { t } from '../../i18n'

import { hasNoAppAccess } from './computers'
import { appList } from './model'

import type { AccountDevice, DeviceAppGrant } from './contract'

type Load =
  { status: 'idle' | 'loading' | 'failed' } | { status: 'loaded'; devices: AccountDevice[] }

/** The person's other devices, read only when asked; a server without phones lists the computers. */
export function OtherDevicesPanel({
  teamId,
  userId,
  grants,
  botId,
  withPhones,
}: {
  teamId: string
  userId: string
  grants: DeviceAppGrant[] | undefined
  botId: string
  withPhones: boolean
}) {
  const headingId = useId()
  const [load, setLoad] = useState<Load>({ status: 'idle' })
  const active = useRef<symbol | null>(null)

  useLayoutEffect(
    () => () => {
      active.current = null
    },
    [],
  )

  async function read() {
    if (active.current) return
    const request = Symbol('other-devices-request')

    active.current = request
    setLoad({ status: 'loading' })
    try {
      const devices: AccountDevice[] = withPhones
        ? await window.api.mexericaDeviceAppsAccountDevices(teamId, userId)
        : await window.api.mexericaDeviceAppsPersonalComputers(teamId, userId)

      if (active.current === request) setLoad({ status: 'loaded', devices })
    } catch {
      if (active.current === request) setLoad({ status: 'failed' })
    } finally {
      if (active.current === request) active.current = null
    }
  }

  const action = {
    idle: t('Load'),
    loading: t('Load'),
    failed: t('Retry'),
    loaded: t('Refresh'),
  }

  return (
    <div role="group" aria-labelledby={headingId} className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 id={headingId} className="font-medium text-main">
          {withPhones ? t('Devices') : t('Computers')}
        </h3>
        <Button
          type="button"
          size="sm"
          variant="secondary"
          disabled={load.status === 'loading'}
          onClick={() => void read()}
        >
          {action[load.status]}
        </Button>
      </div>
      {load.status === 'loading' && <p role="status">{t('Loading…')}</p>}
      {load.status === 'failed' && (
        <p role="status">
          {withPhones ? t('Could not load devices.') : t('Could not load computers.')}
        </p>
      )}
      {load.status === 'loaded' &&
        (load.devices.length ? (
          <OtherDevices devices={load.devices} grants={grants} botId={botId} />
        ) : (
          <p role="status">{withPhones ? t('No other devices.') : t('No computer available')}</p>
        ))}
    </div>
  )
}

/** The name of a device that registered without one. */
const SYSTEMS: Record<string, string> = {
  macos: 'Mac',
  windows: 'Windows',
  linux: 'Linux',
  ios: 'iPhone',
  android: 'Android',
}

function connects(apps: AccountDevice['apps']) {
  if (!apps) return t('Could not verify compatible apps.')

  return apps.length ? t('Can connect: {apps}', { apps: appList(apps) }) : t('No compatible apps.')
}

function OtherDevices({
  devices,
  grants,
  botId,
}: {
  devices: AccountDevice[]
  grants: DeviceAppGrant[] | undefined
  botId: string
}) {
  return (
    <ul className="divide-y divide-line-control rounded-lg border border-line-control bg-surface-sunken">
      {devices.map(({ deviceId, label, platform, online, apps }) => {
        const Icon = platform === 'ios' || platform === 'android' ? Smartphone : Laptop

        return (
          <li key={deviceId} className="space-y-1 px-4 py-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="flex min-w-0 items-center gap-2 font-medium text-main">
                <Icon aria-hidden="true" className="h-4 w-4 shrink-0 text-secondary" />
                <bdi className="break-all">{label || (platform && SYSTEMS[platform])}</bdi>
              </h3>
              {typeof online === 'boolean' && <span>{online ? t('Online') : t('Offline')}</span>}
            </div>
            <p>{connects(apps)}</p>
            {apps?.length !== 0 && botId && grants && hasNoAppAccess(grants, deviceId, botId) && (
              <p>{t('No app access for this Bot.')}</p>
            )}
          </li>
        )
      })}
    </ul>
  )
}
