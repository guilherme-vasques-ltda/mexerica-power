import { Collapsible } from '@base-ui/react/collapsible'
import { ChevronRight } from 'lucide-react'

import { Modal } from '../../components/Modal'
import { Button } from '../../components/ui/button'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'

import { CATALOG_GRID, accountsLines } from './catalog-card'
import { catalogServiceText } from './catalog-text'
import { CatalogReturn } from './CatalogConnections'
import { ServiceLogo } from './CatalogPicker'
import { CatalogQueryCards } from './CatalogQueryCards'
import { CatalogServiceAccounts, ServiceRow } from './CatalogServiceRow'
import { useRequestCatalogSetup } from './use-catalog'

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
            <ServiceLogo service={service} />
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

/**
 * The "More services" section of the Connectors grid, the administrator-only list of services
 * that still need setup, and a service's accounts once it is opened.
 */
export function CatalogGrid({ grid }: { grid: CatalogGridState }) {
  const { caps, pages, detail } = grid

  if (!caps) return null
  const waiting = grid.pending.length + grid.adminCards.length

  return (
    <>
      {grid.services.length > 0 && (
        <section>
          <h2 className="mb-1.5 border-b border-line-control/55 pb-2.5 text-[13px] font-medium text-main">
            {t('More services (Mexerica Plugins)')}
          </h2>
          <div className={CATALOG_GRID}>
            {grid.services.map((service) => (
              <ServiceRow
                key={service.slug}
                slug={service.slug}
                name={service.name}
                text={service.text}
                logo={<ServiceLogo service={service} size={20} />}
                accounts={accountsLines(grid.accountsOf(service.slug))}
                onActivate={() => grid.open(service)}
              />
            ))}
          </div>
          {pages.hasNextPage && (
            <div className="mt-2 flex justify-center">
              <Button
                type="button"
                variant="secondary"
                size="sm"
                disabled={pages.isFetchingNextPage}
                onClick={() =>
                  void pages.fetchNextPage().then(({ error }) => {
                    if (error) toast.apiError(t('Could not load more services'), error)
                  })
                }
              >
                {t('Show more')}
              </Button>
            </div>
          )}
        </section>
      )}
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
      {detail && (
        <Modal open title={detail.name} onClose={grid.closeDetail}>
          <div className="px-4 py-3">
            <CatalogServiceAccounts
              teamId={grid.teamId}
              caps={caps}
              slug={detail.slug}
              keyed={detail.key}
              busy={grid.busy}
              onAdd={() =>
                grid.connect(detail.slug, detail.key ? 'personal_key' : 'composio_managed')
              }
            />
          </div>
        </Modal>
      )}
      {grid.enabled && <CatalogReturn teamId={grid.teamId} />}
    </>
  )
}
