import { useQuery } from '@tanstack/react-query'
import { Laptop } from 'lucide-react'
import { useState } from 'react'

import { agentSessionsQuery } from '../../components/sidebar/agentSessions'
import { Button } from '../../components/ui/button'
import { AppSelect } from '../../components/ui/select'
import { useCurrentUser } from '../../hooks/useCurrentUser'
import { t } from '../../i18n'
import { isBotRow } from '../../lib/agentAvatarChoices'
import { isMac } from '../../lib/platform'
import { queryClient } from '../../lib/query/client'
import { useBergaChatId } from '../berga/queries'

import { AppRowView } from './AppRowView'
import { compatibleLocalApps, hasAppStatus, hasNoAppAccess } from './computers'
import {
  ACCOUNT_DEVICES_VERSION,
  isDestinationApp,
  NO_DEVICE_APPS,
  PERSONAL_COMPUTERS_VERSION,
} from './contract'
import { DestinationList } from './DestinationList'
import { destinationApps } from './destinations'
import { appRow, macApps, nowSummary } from './model'
import { OtherDevicesPanel } from './OtherComputers'
import { pickerBots } from './picker'
import {
  useAskSystem,
  useDeviceAppGrants,
  useDeviceAppsCapabilities,
  useSetDeviceAppGrant,
  useThisMac,
} from './state'

import type { DeviceAppGrant, DeviceAppOffer, ThisMac } from './contract'

function LoadFailed({ text, retry }: { text: string; retry: () => void }) {
  return (
    <div className="flex flex-wrap items-center gap-2 text-secondary">
      <p role="status">{text}</p>
      <Button type="button" size="sm" variant="secondary" onClick={retry}>
        {t('Retry')}
      </Button>
    </div>
  )
}

function LookupStatus({
  query,
  error,
}: {
  query: { isError: boolean; isPending: boolean; refetch: () => unknown }
  error: string
}) {
  if (query.isError) return <LoadFailed text={error} retry={() => void query.refetch()} />
  if (query.isPending) return <p role="status">{t('Loading…')}</p>

  return null
}

function MacApps({
  offers,
  thisMac,
  teamId,
  botId,
  bot,
  access,
  settings,
  unverified,
}: {
  offers: DeviceAppOffer[]
  thisMac: ThisMac
  teamId: string
  botId: string
  bot: string
  access: DeviceAppGrant[] | undefined
  settings: boolean
  unverified: boolean
}) {
  const save = useSetDeviceAppGrant(teamId, botId, thisMac.deviceId)
  const ask = useAskSystem()
  const rows = offers.map((offer) => appRow(offer, thisMac, access ?? [], botId))
  const writable = new Set(destinationApps(offers))
  const noAccess = settings && access && hasNoAppAccess(access, thisMac.deviceId, botId)
  const showSummary = noAccess || !unverified || rows.some((row) => row.available)

  return (
    <>
      {access && showSummary && (
        <p
          className="mt-2 rounded-md bg-surface-sheet px-3 py-2 text-[13px] font-medium text-main"
          aria-live="polite"
        >
          {noAccess ? t('No app access for this Bot.') : nowSummary(bot, rows)}
        </p>
      )}
      <ul className="mt-1 divide-y divide-line-control">
        {rows.map((row) => (
          <AppRowView
            key={row.app}
            row={row}
            busy={save.isPending || ask.isPending || !access}
            onAccess={(access) => save.mutate({ app: row.app, access })}
            onAsk={() => ask.mutate(row.app)}
          >
            {access && isDestinationApp(row.app) && writable.has(row.app) && (
              <DestinationList app={row.app} bot={bot} canWrite={row.access === 'readWrite'} />
            )}
          </AppRowView>
        ))}
      </ul>
    </>
  )
}

type Props = { teamId: string; mac?: boolean; settings?: boolean }

export function DeviceAppsSection(props: Props) {
  const userId = useCurrentUser()?.id

  return userId ? (
    <DeviceAppsContent key={JSON.stringify([userId, props.teamId])} {...props} userId={userId} />
  ) : null
}

function DeviceAppsContent({
  teamId,
  mac = isMac,
  settings = false,
  userId,
}: Props & { userId: string }) {
  const capabilities = useDeviceAppsCapabilities()
  const announced = capabilities.isSuccess ? capabilities.data : NO_DEVICE_APPS
  const readLocal = (settings || mac) && announced.apps.length > 0
  const thisMac = useThisMac(readLocal)
  const device = thisMac.isSuccess ? thisMac.data : null
  const local = device && 'apps' in device ? device : null
  const offers = macApps(announced, local, settings || mac)
  const compatible = settings && local ? compatibleLocalApps(offers, local) : offers
  const unverifiedLocal =
    !device || (local !== null && offers.some((offer) => !hasAppStatus(offer, local)))
  const withPhones = announced.accountDevices === ACCOUNT_DEVICES_VERSION
  const readDevices =
    settings && (withPhones || announced.personalComputers === PERSONAL_COMPUTERS_VERSION)
  const botQuery = agentSessionsQuery(teamId)
  const botList = useQuery(
    { ...botQuery, queryKey: [...botQuery.queryKey, 'device-apps', userId] },
    queryClient,
  )
  const rows = botList.isSuccess ? botList.data : []
  const berga = useBergaChatId(announced.apps.length > 0 ? teamId : undefined)
  const bots = pickerBots(
    rows.filter(
      (row) =>
        isBotRow(row) &&
        (!row.teamId || row.teamId === teamId) &&
        (settings ? row.isOwner === true : row.isOwner !== false) &&
        !row.group &&
        row.kind !== 'channel',
    ),
    berga,
  )
  const [picked, setPicked] = useState('')
  const chosen = bots.find((b) => b.sessionId === picked) ?? bots[0]
  const botId = chosen?.sessionId ?? ''
  const botName = chosen?.title || t('Bot|deviceApps')
  const loadGrants = Boolean(announced.apps.length && botId)
  const grants = useDeviceAppGrants(teamId, loadGrants ? botId : '')
  const access = grants.isSuccess ? grants.data : undefined

  if (!settings && (offers.length === 0 || !local)) return null

  function localStatus() {
    if (!settings) return null
    if (!capabilities.isSuccess)
      return <LookupStatus query={capabilities} error={t('Could not load app access.')} />
    if (readLocal && !thisMac.isSuccess)
      return <LookupStatus query={thisMac} error={t('Could not load this computer')} />
    if (unverifiedLocal) return <p>{t('Could not verify compatible apps.')}</p>

    return compatible.length === 0 ? <p>{t('No compatible apps.')}</p> : null
  }

  return (
    <section aria-labelledby="mexerica-device-apps" data-testid="device-apps-section">
      <h2 id="mexerica-device-apps" className="text-[16px] font-semibold text-main">
        {t('Device apps')}
      </h2>
      <p className="mb-4 mt-1 text-[12.5px] leading-snug text-secondary">
        {settings
          ? t('App access works only in your private chat with the Bot.')
          : t(
              'Choose what a Bot can do with the apps on this Mac. This only works in its private chat with you.',
            )}
      </p>
      <div className="space-y-3 text-[13px] text-secondary">
        {botId ? (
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
        ) : null}
        {!botId && (
          <LookupStatus query={botList} error={t('Could not load people, groups and Bots.')} />
        )}
        {!botId && botList.isSuccess && (
          <p className="py-2 text-[12.5px]">
            {settings
              ? t('Create a Bot first to choose its app access.')
              : t('Create a Bot first to let it use apps on this Mac.')}
          </p>
        )}
        {loadGrants && <LookupStatus query={grants} error={t('Could not load app access.')} />}
        {(settings || botId) && (
          <div className="space-y-1 rounded-lg border border-line-control bg-surface-sunken px-4 py-3">
            <h3 className="flex items-center gap-2 font-medium text-main">
              <Laptop aria-hidden="true" className="h-4 w-4 text-secondary" />
              {settings ? t('This computer') : t('This Mac')}
            </h3>
            {localStatus()}
            {botId && local && compatible.length > 0 && (
              <MacApps
                key={botId}
                offers={compatible}
                thisMac={local}
                teamId={teamId}
                botId={botId}
                bot={botName}
                access={access}
                settings={settings}
                unverified={settings && unverifiedLocal}
              />
            )}
          </div>
        )}
        {readDevices && (
          <OtherDevicesPanel
            key={String(withPhones)}
            teamId={teamId}
            userId={userId}
            grants={access}
            botId={botId}
            withPhones={withPhones}
          />
        )}
      </div>
    </section>
  )
}
