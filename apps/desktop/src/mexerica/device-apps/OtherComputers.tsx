import { Laptop } from 'lucide-react'

import { t } from '../../i18n'

import { hasNoAppAccess } from './computers'

import type { otherComputers } from './computers'
import type { DeviceAppGrant } from './contract'

export function OtherComputers({
  computers,
  grants,
  botId,
}: {
  computers: ReturnType<typeof otherComputers>
  grants: DeviceAppGrant[] | undefined
  botId: string
}) {
  if (computers.length === 0) return null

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
