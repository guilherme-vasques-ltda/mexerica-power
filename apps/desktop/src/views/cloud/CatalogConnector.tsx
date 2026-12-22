// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import clsx from 'clsx'

import { Tooltip } from '../../components/ui/tooltip'
import { t } from '../../i18n'

import { CatalogLogo } from './catalog-logo'
import { CONNECTOR_HOVER } from './connector-actions'
import { OverflowMarquee } from './overflow-marquee'

import type { IntegrationPlatformRow } from './team-home-bind'
import type { AddIntegrationKey, CatalogItem } from '../addIntegrationCatalog'
import type { ReactNode } from 'react'

type ConnectedSummary = { text: string; attention: boolean }

/** One catalog card. The whole card opens the connector: its detail view once connected, the add flow before; what a click does shows on hover. */
export function CatalogConnector({
  item,
  installed,
  connectedSummary,
  sharingSummary,
  onAdd,
  onOpen,
  onActivate,
  logo,
  actionLabel,
  tag,
  wrap,
}: {
  /** A short mark beside the name; none by default. */
  tag?: ReactNode
  /** Shows the description on up to three lines instead of one, when its end matters too. */
  wrap?: boolean
  onActivate?: () => void
  logo?: ReactNode
  actionLabel?: string
  item: CatalogItem
  installed: IntegrationPlatformRow[]
  connectedSummary: ConnectedSummary | null
  sharingSummary?: string
  onAdd: (key: AddIntegrationKey) => void
  onOpen: (rows: IntegrationPlatformRow[]) => void
}) {
  const connected = installed.length > 0 || connectedSummary !== null
  const open = () => {
    if (onActivate) onActivate()
    else if (connected) onOpen(installed)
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
          aria-label={
            connected ? t('Open {name}', { name: item.name }) : t('Add {name}', { name: item.name })
          }
          className="min-w-0 flex-1 text-left outline-none focus-visible:shadow-none focus-visible:!outline-none"
        >
          <span dir="auto" className="block truncate text-[13px] font-medium text-main">
            {item.name}
          </span>
          {tag && <span className="mt-0.5 flex">{tag}</span>}
        </button>
        <span
          aria-hidden
          className="invisible absolute right-3 top-3 flex h-7 items-center rounded-lg border border-line-control bg-surface-sheet px-2.5 text-[12px] font-medium text-main group-focus-within:visible group-hover:visible"
        >
          {actionLabel ?? (connected ? t('Manage') : t('Add'))}
        </span>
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
      ) : wrap ? (
        <span className="line-clamp-3 text-[11.5px] text-secondary">{item.description}</span>
      ) : (
        <OverflowMarquee text={item.description} className="text-[11.5px] text-secondary" />
      )}
    </div>
  )
}
