import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'

import { agentSessionsQuery } from '../../components/sidebar/agentSessions'
import { Button } from '../../components/ui/button'
import { AppSelect } from '../../components/ui/select'
import { t } from '../../i18n'
import { isBotRow } from '../../lib/agentAvatarChoices'
import { isMac } from '../../lib/platform'
import { queryClient } from '../../lib/query/client'

import { DestinationList } from './DestinationList'
import { destinationApps } from './destinations'
import { appRow, macApps } from './model'
import {
  openSystemSettings,
  useAskSystem,
  useDeviceAppGrants,
  useDeviceAppsCapabilities,
  useSetDeviceAppGrant,
  useThisMac,
} from './state'

import type { DeviceAppAccess, DeviceAppOffer, ThisMac } from './contract'
import type { AppRow } from './model'

function Row({
  row,
  busy,
  onAccess,
  onAsk,
}: {
  row: AppRow
  busy: boolean
  onAccess: (access: DeviceAppAccess) => void
  onAsk: () => void
}) {
  return (
    <li
      className="flex flex-wrap items-center justify-between gap-3 py-2.5"
      data-testid={`device-app-${row.app}`}
    >
      <div className="min-w-0">
        <p className="text-[13px] font-medium text-main">{row.label}</p>
        <p className="text-[11.5px] text-tertiary">{row.systemText}</p>
        <p
          className={row.available ? 'text-[11.5px] text-success' : 'text-[11.5px] text-tertiary'}
          aria-live="polite"
        >
          {row.availableText}
        </p>
      </div>
      <div className="flex items-center gap-2">
        {row.canAsk && (
          <Button type="button" size="sm" variant="secondary" disabled={busy} onClick={onAsk}>
            {t('Allow in macOS')}
          </Button>
        )}
        {row.needsSettings && (
          <Button
            type="button"
            size="sm"
            variant="secondary"
            onClick={() => openSystemSettings(row.app)}
          >
            {t('Open macOS settings')}
          </Button>
        )}
        <AppSelect
          size="sm"
          value={row.access}
          options={row.choices}
          disabled={busy}
          ariaLabel={t('What this Bot can do in {app}', { app: row.label })}
          onValueChange={(value) => onAccess(value as DeviceAppAccess)}
        />
        {row.canRevoke && (
          <Button
            type="button"
            size="sm"
            variant="ghost"
            disabled={busy}
            aria-label={t('Revoke {app} for this Bot', { app: row.label })}
            onClick={() => onAccess('none')}
          >
            {t('Revoke')}
          </Button>
        )}
      </div>
    </li>
  )
}

function MacApps({
  offers,
  thisMac,
  botId,
}: {
  offers: DeviceAppOffer[]
  thisMac: ThisMac
  botId: string
}) {
  const grants = useDeviceAppGrants(botId)
  const save = useSetDeviceAppGrant(botId, thisMac.deviceId)
  const ask = useAskSystem()

  return (
    <ul className="divide-y divide-line-control">
      {offers.map((offer) => {
        const row = appRow(offer, thisMac, grants.data ?? [], botId)

        return (
          <Row
            key={offer.app}
            row={row}
            busy={save.isPending || ask.isPending || !grants.data}
            onAccess={(access) => save.mutate({ app: offer.app, access })}
            onAsk={() => ask.mutate(offer.app)}
          />
        )
      })}
    </ul>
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
  const bots = rows.filter(
    (row) => isBotRow(row) && row.isOwner !== false && !row.group && row.kind !== 'channel',
  )
  const [picked, setPicked] = useState('')
  const botId = bots.some((b) => b.sessionId === picked) ? picked : (bots[0]?.sessionId ?? '')

  if (offers.length === 0 || !thisMac.data) return null

  return (
    <section aria-labelledby="mexerica-device-apps" data-testid="device-apps-section">
      <div className="text-[11px] uppercase tracking-wider text-tertiary font-medium mb-1">
        <span id="mexerica-device-apps">{t('Device apps')}</span>
      </div>
      <p className="mb-3 text-[11.5px] text-tertiary leading-snug">
        {t(
          'Let a Bot use apps on this Mac, only in its private chat with you. macOS asks once, only when you click.',
        )}
      </p>
      <div className="rounded-lg border border-line-control bg-surface-sunken px-3 py-2">
        <div className="flex items-center justify-between gap-3 pb-2">
          <p className="text-[13px] font-medium text-main">{t('This Mac')}</p>
          {bots.length > 0 && (
            <AppSelect
              size="sm"
              value={botId}
              ariaLabel={t('Bot|deviceApps')}
              options={bots.map((b) => ({
                value: b.sessionId,
                label: b.title || t('Bot|deviceApps'),
              }))}
              onValueChange={setPicked}
            />
          )}
        </div>
        {botId ? (
          <MacApps offers={offers} thisMac={thisMac.data} botId={botId} />
        ) : (
          <p className="py-2 text-[12px] text-tertiary">
            {t('Create a Bot first to let it use apps on this Mac.')}
          </p>
        )}
        <div className="divide-y divide-line-control border-t border-line-control">
          {destinationApps(offers).map((app) => (
            <DestinationList key={app} app={app} />
          ))}
        </div>
      </div>
    </section>
  )
}
