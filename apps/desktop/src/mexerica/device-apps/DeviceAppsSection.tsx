import { useQuery } from '@tanstack/react-query'
import { Laptop } from 'lucide-react'
import { useState } from 'react'

import { agentSessionsQuery } from '../../components/sidebar/agentSessions'
import { AppSelect } from '../../components/ui/select'
import { t } from '../../i18n'
import { isBotRow } from '../../lib/agentAvatarChoices'
import { isMac } from '../../lib/platform'
import { queryClient } from '../../lib/query/client'
import { useBergaChatId } from '../berga/queries'

import { AppRowView } from './AppRowView'
import { isDestinationApp } from './contract'
import { DestinationList } from './DestinationList'
import { destinationApps } from './destinations'
import { appRow, macApps, nowSummary } from './model'
import { pickerBots } from './picker'
import {
  useAskSystem,
  useDeviceAppGrants,
  useDeviceAppsCapabilities,
  useSetDeviceAppGrant,
  useThisMac,
} from './state'

import type { DeviceAppOffer, ThisMac } from './contract'

function MacApps({
  offers,
  thisMac,
  botId,
  bot,
}: {
  offers: DeviceAppOffer[]
  thisMac: ThisMac
  botId: string
  bot: string
}) {
  const grants = useDeviceAppGrants(botId)
  const save = useSetDeviceAppGrant(botId, thisMac.deviceId)
  const ask = useAskSystem()
  const rows = offers.map((offer) => appRow(offer, thisMac, grants.data ?? [], botId))
  const writable = new Set(destinationApps(offers))

  return (
    <div className="rounded-lg border border-line-control bg-surface-sunken px-4 py-3">
      <div className="flex items-center gap-2 text-[13px] font-medium text-main">
        <Laptop aria-hidden="true" className="h-4 w-4 text-secondary" />
        {t('This Mac')}
      </div>
      {grants.data && (
        <p
          className="mt-2 rounded-md bg-surface-sheet px-3 py-2 text-[13px] font-medium text-main"
          aria-live="polite"
        >
          {nowSummary(bot, rows)}
        </p>
      )}
      <ul className="mt-1 divide-y divide-line-control">
        {rows.map((row) => (
          <AppRowView
            key={row.app}
            row={row}
            busy={save.isPending || ask.isPending || !grants.data}
            onAccess={(access) => save.mutate({ app: row.app, access })}
            onAsk={() => ask.mutate(row.app)}
          >
            {isDestinationApp(row.app) && writable.has(row.app) && (
              <DestinationList app={row.app} bot={bot} canWrite={row.access === 'readWrite'} />
            )}
          </AppRowView>
        ))}
      </ul>
    </div>
  )
}

/**
 * "Device apps": what each of the person's Bots may do with this Mac's apps. Nothing shows on
 * Windows or Linux, or when the server does not announce device apps.
 */
export function DeviceAppsSection({ teamId, mac = isMac }: { teamId: string; mac?: boolean }) {
  const capabilities = useDeviceAppsCapabilities()
  const thisMac = useThisMac(mac && capabilities.apps.length > 0)
  const offers = macApps(capabilities, thisMac.data, mac)
  const rows = useQuery(agentSessionsQuery(teamId), queryClient).data ?? []
  const berga = useBergaChatId(teamId)
  const bots = pickerBots(
    rows.filter(
      (row) => isBotRow(row) && row.isOwner !== false && !row.group && row.kind !== 'channel',
    ),
    berga,
  )
  const [picked, setPicked] = useState('')
  const chosen = bots.find((b) => b.sessionId === picked) ?? bots[0]
  const botId = chosen?.sessionId ?? ''
  const botName = chosen?.title || t('Bot|deviceApps')

  if (offers.length === 0 || !thisMac.data) return null

  return (
    <section aria-labelledby="mexerica-device-apps" data-testid="device-apps-section">
      <h2 id="mexerica-device-apps" className="text-[16px] font-semibold text-main">
        {t('Device apps')}
      </h2>
      <p className="mb-4 mt-1 text-[12.5px] leading-snug text-secondary">
        {t(
          'Choose what a Bot can do with the apps on this Mac. This only works in its private chat with you.',
        )}
      </p>
      {botId ? (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-line-control bg-surface-sunken px-4 py-3">
            <div className="min-w-0">
              <p className="text-[11.5px] text-tertiary">{t('Bot you are setting up')}</p>
              <p className="text-[12.5px] text-secondary">
                {t('The access choices below apply only to {bot}.', { bot: botName })}
              </p>
            </div>
            <AppSelect
              size="sm"
              value={botId}
              ariaLabel={t('Bot you are setting up')}
              options={bots.map((b) => ({
                value: b.sessionId,
                label: b.title || t('Bot|deviceApps'),
              }))}
              onValueChange={setPicked}
            />
          </div>
          <MacApps key={botId} offers={offers} thisMac={thisMac.data} botId={botId} bot={botName} />
        </div>
      ) : (
        <p className="py-2 text-[12.5px] text-tertiary">
          {t('Create a Bot first to let it use apps on this Mac.')}
        </p>
      )}
    </section>
  )
}
