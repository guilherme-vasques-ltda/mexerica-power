// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import clsx from 'clsx'
import { CircleCheck, CircleAlert } from 'lucide-react'
import { useContext, useId } from 'react'

import { RouteLabel } from '../../mexerica/composio/catalog-overview'
import { CategorySlot } from '../../mexerica/catalog-hub/category-slot'
import { t } from '../../i18n'
import { cardSource } from '../../mexerica/composio/card-source'
import { firstSentence } from '../../mexerica/composio/first-sentence'
import { SourceTag } from '../../mexerica/composio/SourceTag'

import { CatalogLogo } from './catalog-logo'
import { CONNECTOR_HOVER } from './connector-actions'

import type { IntegrationPlatformRow } from './team-home-bind'
import type { CardSource } from '../../mexerica/composio/card-source'
import type { AddIntegrationKey, CatalogItem } from '../addIntegrationCatalog'
import type { ReactNode } from 'react'

type ConnectedSummary = { text: string; attention: boolean }

/**
 * One catalog card: the logo, the name, where it comes from and, once connected, its accounts. What
 * the service does is also shown in the Desktop catalog.
 */
export function CatalogConnector({
  item,
  installed,
  connectedSummary,
  sharingSummary,
  onAdd,
  onOpen,
  onActivate,
  logo,
  source = cardSource(item.key, installed),
  note,
}: {
  /** Where the sign-in goes, marked under the name; read from the card's provider unless said. */
  source?: CardSource
  /** A state the person should know before opening it, such as not being offered here. */
  note?: string
  onActivate?: () => void
  logo?: ReactNode
  item: CatalogItem
  installed: IntegrationPlatformRow[]
  connectedSummary: ConnectedSummary | null
  sharingSummary?: string
  onAdd: (key: AddIntegrationKey) => void
  onOpen: (rows: IntegrationPlatformRow[]) => void
}) {
  const desktop = useContext(CategorySlot) !== undefined
  const route = useContext(RouteLabel)
  const sourceName =
    source === 'plugins' ? t('Mexerica Plugins') : source ? t('Mexerica Native') : undefined
  const label = [...new Set([item.name, route, sourceName])].filter(Boolean).join(' · ')
  const sourceId = useId()
  const open = () => {
    if (onActivate) onActivate()
    else if (installed.length > 0) onOpen(installed)
    else onAdd(item.key)
  }

  const status = connectedSummary?.attention ? t('Needs attention') : t('Connected')
  const StatusIcon = connectedSummary?.attention ? CircleAlert : CircleCheck
  const info = connectedSummary
    ? (sharingSummary ?? connectedSummary.text)
    : (note ?? (desktop ? item.description : undefined))

  return (
    <div className="group min-w-0 contents">
      <button
        type="button"
        onClick={open}
        aria-label={t('Open {name}', { name: desktop ? label : item.name })}
        aria-describedby={desktop ? (info ? sourceId : undefined) : source ? sourceId : undefined}
        title={[label, info].filter(Boolean).join(' · ')}
        className={clsx(
          'catalog-card flex min-w-0 items-center gap-3 rounded-xl border border-line-control/60 p-3 text-start focus-visible:ring-2 focus-visible:ring-line-focus',
          CONNECTOR_HOVER,
        )}
      >
        <span className="catalog-mark relative flex size-8 shrink-0 items-center justify-center">
          {logo ?? <CatalogLogo provider={item.key} size={desktop ? 30 : 20} />}
          {connectedSummary && (
            <StatusIcon
              aria-hidden
              size={16}
              className={clsx(
                'absolute -bottom-1 -end-1 rounded-full bg-surface-sheet',
                connectedSummary.attention ? 'text-warning' : 'text-success',
              )}
            />
          )}
        </span>
        <span className="min-w-0 flex-1">
          <span className="line-clamp-2 text-[15px] font-semibold text-main [overflow-wrap:anywhere]">
            <bdi>{item.name}</bdi>
          </span>
          {route && <span className="block text-[12px] font-medium text-secondary">{route}</span>}
          {info && (
            <span id={desktop ? sourceId : undefined} className="block text-[13px] text-secondary">
              {connectedSummary ? (
                <>
                  <span className="sr-only">{status} </span>
                  <span className="line-clamp-3 [overflow-wrap:anywhere]">{info}</span>
                </>
              ) : (
                <span className={note ? '' : 'line-clamp-4'}>{note ?? firstSentence(info)}</span>
              )}
            </span>
          )}
        </span>
        {source && (
          <span id={desktop ? undefined : sourceId} className="catalog-source flex">
            <SourceTag source={source} />
          </span>
        )}
      </button>
    </div>
  )
}
