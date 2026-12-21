import { Laptop } from 'lucide-react'
import { useId, useLayoutEffect, useRef, useState } from 'react'

import { Button } from '../../components/ui/button'
import { t } from '../../i18n'

import { hasNoAppAccess } from './computers'

import type { DeviceAppGrant, PersonalComputer } from './contract'

type Load =
  { status: 'idle' | 'loading' | 'failed' } | { status: 'loaded'; computers: PersonalComputer[] }

export function PersonalComputersPanel({
  teamId,
  userId,
  grants,
  botId,
}: {
  teamId: string
  userId: string
  grants: DeviceAppGrant[] | undefined
  botId: string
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
    const request = Symbol('personal-computers-request')

    active.current = request
    setLoad({ status: 'loading' })
    try {
      const computers = await window.api.mexericaDeviceAppsPersonalComputers(teamId, userId)

      if (active.current === request) setLoad({ status: 'loaded', computers })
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
          {t('Computers')}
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
      {load.status === 'failed' && <p role="status">{t('Could not load computers.')}</p>}
      {load.status === 'loaded' &&
        (load.computers.length ? (
          <OtherComputers computers={load.computers} grants={grants} botId={botId} />
        ) : (
          <p role="status">{t('No computer available')}</p>
        ))}
    </div>
  )
}

function OtherComputers({
  computers,
  grants,
  botId,
}: {
  computers: PersonalComputer[]
  grants: DeviceAppGrant[] | undefined
  botId: string
}) {
  return (
    <ul className="divide-y divide-line-control rounded-lg border border-line-control bg-surface-sunken">
      {computers.map(({ deviceId, label, online }) => (
        <li key={deviceId} className="space-y-1 px-4 py-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="flex min-w-0 items-center gap-2 font-medium text-main">
              <Laptop aria-hidden="true" className="h-4 w-4 shrink-0 text-secondary" />
              <bdi className="break-all">{label}</bdi>
            </h3>
            {typeof online === 'boolean' && <span>{online ? t('Online') : t('Offline')}</span>}
          </div>
          <p>{t('Could not verify compatible apps.')}</p>
          {botId && grants && hasNoAppAccess(grants, deviceId, botId) && (
            <p>{t('No app access for this Bot.')}</p>
          )}
        </li>
      ))}
    </ul>
  )
}
