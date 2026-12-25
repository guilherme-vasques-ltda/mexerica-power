// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import clsx from 'clsx'
import { useId } from 'react'

import { Tooltip } from '../../components/ui/tooltip'
import { t } from '../../i18n'
import { cardSource } from '../../mexerica/composio/card-source'
import { SourceTag } from '../../mexerica/composio/SourceTag'

import { CatalogLogo } from './catalog-logo'
import { CONNECTOR_HOVER } from './connector-actions'
import { OverflowMarquee } from './overflow-marquee'

import type { IntegrationPlatformRow } from './team-home-bind'
import type { CardSource } from '../../mexerica/composio/card-source'
import type { AddIntegrationKey, CatalogItem } from '../addIntegrationCatalog'
import type { ReactNode } from 'react'

type ConnectedSummary = { text: string; attention: boolean }

/**
 * One catalog card: the logo, the name, where it comes from and, once connected, its accounts. What
 * the service does is on its page, which the whole card, its one control, opens.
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
  const sourceId = useId()
  const open = () => {
    if (onActivate) onActivate()
    else if (installed.length > 0) onOpen(installed)
    else onAdd(item.key)
  }

  return (
    <div
      onClick={open}
      className={clsx(
        'group relative flex min-w-0 flex-col gap-1.5 rounded-xl border border-line-control/55 p-2.5',
        CONNECTOR_HOVER,
      )}
    >
      <div className="flex min-w-0 items-start gap-2">
        <span className="flex h-7 w-7 flex-none items-center justify-center rounded-md border border-line-control/55 bg-surface shadow-[0_1px_2px_rgba(0,0,0,0.04)]">
          {logo ?? <CatalogLogo provider={item.key} />}
        </span>
        <button
          type="button"
          aria-label={t('Open {name}', { name: item.name })}
          aria-describedby={source ? sourceId : undefined}
          className="min-w-0 flex-1 text-left outline-none focus-visible:shadow-none focus-visible:!outline-none"
        >
          <span dir="auto" className="block truncate text-[13px] font-medium text-main">
            {item.name}
          </span>
          {source && (
            <span id={sourceId} className="mt-0.5 flex">
              <SourceTag source={source} />
            </span>
          )}
        </button>
      </div>
      {connectedSummary ? (
        <span className="flex min-w-0 items-center gap-1.5 text-[11.5px] text-secondary">
          <Tooltip content={connectedSummary.attention ? t('Needs attention') : t('Connected')}>
            <span
              className={clsx(
                'h-1.5 w-1.5 flex-none rounded-full',
                connectedSummary.attention ? 'bg-warning' : 'bg-success',
              )}
            />
          </Tooltip>
          <span className="sr-only">
            {connectedSummary.attention ? t('Needs attention:') : t('Connected:')}{' '}
          </span>
          <OverflowMarquee text={sharingSummary ?? connectedSummary.text} className="min-w-0" />
        </span>
      ) : (
        note && <span className="text-[11.5px] text-secondary">{note}</span>
      )}
    </div>
  )
}
