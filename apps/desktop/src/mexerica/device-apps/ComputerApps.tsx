import { useState } from 'react'

import { t } from '../../i18n'

import { savedAccess } from './access-change'
import { AccessDialog } from './AccessDialog'
import { appRows, isUnverified, localStatus } from './app-rows'
import { AppRowView } from './AppRowView'
import { HERE } from './computers'
import { isDestinationApp } from './contract'
import { DestinationList } from './DestinationList'
import { destinationApps } from './destinations'
import { together } from './lookup'
import { LookupStatus } from './LookupStatus'
import { macBlock, otherMacBlock } from './model'
import { offeredFor, skybergaRow } from './picker'
import { useAskSystem, useOtherMacStatus, useRefreshGrants, useSkybergaChat } from './state'

import type { Computer } from './computers'
import type {
  DeviceAppGrant,
  DeviceAppId,
  DeviceAppOffer,
  DeviceStatus,
  LocalDeviceApps,
} from './contract'
import type { Lookup } from './lookup'
import type { PickerBot } from './picker'

type Result<T> = Lookup & { data: T | undefined; isFetching: boolean }

/** What the chosen computer says about its apps, or the lookup still to answer. */
function useComputerStatus(
  teamId: string,
  computer: Computer,
  thisMac: Result<LocalDeviceApps>,
  asksOthers: boolean,
  listedAt: number,
): { status: DeviceStatus } | { lookup: Lookup } {
  const here = computer.key === HERE
  const ask = !here && !computer.noApps && asksOthers
  const other = useOtherMacStatus(teamId, computer.deviceId, listedAt, ask)

  if (here)
    return thisMac.data === undefined || thisMac.isError
      ? { lookup: thisMac }
      : { status: localStatus(thisMac.data) }
  if (computer.noApps) return { status: { state: 'unsupported' } }
  if (!ask) return { status: { state: computer.online === false ? 'offline' : 'unknown' } }

  return other.data && !other.isError ? { status: other.data } : { lookup: other }
}

/** Why the list is empty or only lets access be taken away; none when every app answered. */
function StatusNote({
  computer,
  status,
  offers,
  empty,
}: {
  computer: Computer
  status: DeviceStatus
  offers: readonly DeviceAppOffer[]
  empty: boolean
}) {
  if (status.state === 'offline')
    return (
      <p role="status">
        {t(
          '{computer} is offline. Until it connects, you can only remove access that is already saved.',
          { computer: computer.name },
        )}
      </p>
    )
  if (isUnverified(offers, status))
    return <p role="status">{t('Could not verify compatible apps.')}</p>

  return empty || status.state === 'unsupported' ? (
    <p role="status">{t('No compatible apps.')}</p>
  ) : null
}

/** The apps of one computer, each with the Bots that may use it. */
export function ComputerApps({
  teamId,
  computer,
  thisMac,
  asksOthers,
  listedAt,
  offers,
  botList,
  bots: own,
  skyberga,
  grants,
}: {
  teamId: string
  computer: Computer
  thisMac: Result<LocalDeviceApps>
  /** Whether the server can ask another Mac what macOS allows there. */
  asksOthers: boolean
  /** When the list of computers was last read. */
  listedAt: number
  offers: readonly DeviceAppOffer[]
  botList: Lookup
  bots: readonly PickerBot[]
  /** The server knows the access of Skyberga's own chat. */
  skyberga: boolean
  grants: Result<DeviceAppGrant[]>
}) {
  const [choosing, setChoosing] = useState<DeviceAppId | null>(null)
  const ask = useAskSystem()
  const refresh = useRefreshGrants(teamId)
  const here = computer.key === HERE
  const answer = useComputerStatus(teamId, computer, thisMac, asksOthers, listedAt)
  const saved = grants.isError ? undefined : grants.data
  const ready = !botList.isPending && !botList.isError && saved !== undefined
  const waiting = together(botList, grants, ...('lookup' in answer ? [answer.lookup] : []))
  const { deviceId } = computer
  const chat = useSkybergaChat(teamId, here && skyberga ? deviceId : undefined)
  const bots = chat.data ? [skybergaRow(chat.data), ...own] : own
  const rows =
    'status' in answer && ready
      ? appRows(
          offers,
          answer.status,
          bots,
          (botId, app) => savedAccess(saved, botId, deviceId, app),
          (app, system) =>
            here ? macBlock(app, system) : otherMacBlock(app, system, computer.name),
        )
      : []
  const writable = new Set(destinationApps(offers))
  const row = rows.find(({ app }) => app === choosing)

  return (
    <section className="space-y-2" data-testid="computer-apps">
      <h2 className="text-[14px] font-semibold text-main">
        {t('Apps on {computer}', { computer: computer.name })}
      </h2>
      <LookupStatus
        query={waiting}
        error={
          'lookup' in answer && answer.lookup.isError
            ? t('Could not load this computer')
            : t('Could not load app access.')
        }
      />
      {'status' in answer && ready && bots.length === 0 && (
        <p>{t('Create a Bot first to choose its app access.')}</p>
      )}
      {'status' in answer && ready && (
        <StatusNote
          computer={computer}
          status={answer.status}
          offers={offers}
          empty={rows.length === 0}
        />
      )}
      {rows.length > 0 && (
        <ul className="divide-y divide-line-control border-y border-line-control">
          {rows.map((item) => (
            <AppRowView
              key={item.app}
              row={item}
              busy={ask.isPending}
              {...(bots.length > 0 && deviceId ? { onChoose: () => setChoosing(item.app) } : {})}
              onAsk={() => ask.mutate(item.app)}
            >
              {here && isDestinationApp(item.app) && writable.has(item.app) && (
                <DestinationList
                  app={item.app}
                  canWrite={item.holders.some(({ access }) => access === 'readWrite')}
                />
              )}
            </AppRowView>
          ))}
        </ul>
      )}
      {row && deviceId && (
        <AccessDialog
          key={row.app}
          row={row}
          computer={computer.name}
          bots={bots.filter(offeredFor(row.app))}
          save={(botId, access) =>
            window.api.mexericaDeviceAppsSetGrant({ botId, deviceId, app: row.app, access })
          }
          onSaved={refresh}
          onClose={() => setChoosing(null)}
        />
      )}
    </section>
  )
}
