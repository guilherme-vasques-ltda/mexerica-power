import { Collapsible } from '@base-ui/react/collapsible'
import { ChevronRight } from 'lucide-react'

import { Button } from '../../components/ui/button'
import { t } from '../../i18n'

import { catalogServiceText, queryCardDetail } from './catalog-text'
import { CatalogReturn } from './CatalogConnections'
import { CatalogQueryCards } from './CatalogQueryCards'
import { ConnectionLogo } from './ConnectionLogo'
import { CatalogServicePage } from './CatalogServicePage'
import { queryCatalogCards } from './contract'
import { useRequestCatalogSetup } from './use-catalog-setup'

import type { CatalogGridState } from './use-catalog-grid'

function PendingServices({ grid }: { grid: CatalogGridState }) {
  const requestSetup = useRequestCatalogSetup(grid.teamId)
  const caps = grid.caps

  if (!caps) return null

  return (
    <div className="space-y-2 pt-2">
      <p className="text-[12px] text-secondary">
        {t('Only administrators see these. Set each one up once, for everyone on this server.')}
      </p>
      {grid.adminCards.length > 0 && (
        <CatalogQueryCards
          caps={caps}
          ids={grid.adminCards}
          busy={grid.busy}
          connect={(toolkit) => grid.connect(toolkit, 'composio_managed')}
        />
      )}
      <div className="-mx-2">
        {grid.pending.map((service) => (
          <div key={service.slug} className="flex items-center gap-3 rounded-lg px-2 py-2">
            <ConnectionLogo
              teamId={grid.teamId}
              toolkit={service.slug}
              name={service.name}
              logoUrl={service.logoUrl}
              lazyImage
            />
            <span className="min-w-0 flex-1">
              <span className="block truncate text-[13.5px] font-medium text-main">
                {service.name}
              </span>
              <span className="block truncate text-[12px] text-secondary">
                {catalogServiceText(service)}
              </span>
            </span>
            {caps.genericKeys && service.authState === 'needs_setup' && (
              <Button
                type="button"
                size="sm"
                variant="secondary"
                disabled={service.setupRequested === true || requestSetup.isPending}
                aria-label={t('Request setup for {name}', { name: service.name })}
                onClick={() => requestSetup.mutate({ toolkit: service.slug, name: service.name })}
              >
                {service.setupRequested ? t('Setup requested') : t('Request setup')}
              </Button>
            )}
          </div>
        ))}
      </div>
    </div>
  )
}

/** A native card's detail when Mexerica Plugins reaches it too: the full connector, then ours. */
function NativeChoice({
  grid,
  slug,
  name,
}: {
  grid: CatalogGridState
  slug: string
  name: string
}) {
  const read = queryCatalogCards.find(({ id }) => id === slug)

  return (
    <>
      <Button
        type="button"
        size="sm"
        variant="secondary"
        onClick={() => {
          grid.closeDetail()
          grid.detail?.native?.()
        }}
      >
        {grid.detail?.nativeLabel ?? t('Set up {name}', { name })}
      </Button>
      {read && <p className="text-[12px] text-secondary">{queryCardDetail(read.id)}</p>}
    </>
  )
}

/** A service's accounts through Mexerica Plugins, as a page of Connectors. */
export function CatalogServiceDetail({ grid }: { grid: CatalogGridState }) {
  const { caps, detail } = grid

  if (!caps || !detail) return null

  return (
    <CatalogServicePage
      teamId={grid.teamId}
      caps={caps}
      slug={detail.slug}
      name={detail.name}
      keyed={detail.key}
      logoUrl={grid.logoOf(detail.slug)}
      busy={grid.busy}
      notice={
        detail.native && (
          <div className="space-y-2">
            <NativeChoice grid={grid} slug={detail.slug} name={detail.name} />
          </div>
        )
      }
      {...(detail.native &&
        !detail.nativeLabel && {
          addLabel: t('Connect with {name}', { name: t('Mexerica Plugins') }),
        })}
      onAdd={(bots, onStarted) =>
        grid.connect(detail.slug, detail.key ? 'personal_key' : 'composio_managed', bots, onStarted)
      }
    />
  )
}

/** The administrator-only list of services that still need setup. */
export function CatalogGrid({ grid }: { grid: CatalogGridState }) {
  const { caps } = grid

  if (!caps) return null
  const waiting = grid.pending.length + grid.adminCards.length

  return (
    <>
      {waiting > 0 && (
        <Collapsible.Root>
          <Collapsible.Trigger className="group flex w-full items-center gap-1.5 border-b border-line-control/55 pb-2.5 text-left text-[13px] font-medium text-main">
            <ChevronRight
              aria-hidden
              className="h-3.5 w-3.5 text-tertiary transition-transform group-data-[panel-open]:rotate-90"
            />
            {t('Need setup by an administrator ({n})', { n: waiting })}
          </Collapsible.Trigger>
          <Collapsible.Panel>
            <PendingServices grid={grid} />
          </Collapsible.Panel>
        </Collapsible.Root>
      )}
      {grid.enabled && <CatalogReturn teamId={grid.teamId} />}
    </>
  )
}
