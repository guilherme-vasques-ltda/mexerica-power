import { Collapsible } from '@base-ui/react/collapsible'
import { ChevronRight } from 'lucide-react'

import { Modal } from '../../components/Modal'
import { Button } from '../../components/ui/button'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'

import { CATALOG_GRID, accountsLines } from './catalog-card'
import { catalogServiceText, queryCardDetail } from './catalog-text'
import { CatalogReturn } from './CatalogConnections'
import { CatalogQueryCards } from './CatalogQueryCards'
import { ConnectionLogo } from './ConnectionLogo'
import { CatalogServiceAccounts, ServiceRow } from './CatalogServiceRow'
import { queryCatalogCards } from './contract'
import { useRequestCatalogSetup } from './use-catalog'

import type { PluginCategoryId } from './catalog-categories'
import type { CatalogGridState, CategoryPick } from './use-catalog-grid'

type Service = CatalogGridState['services'][number]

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
        {t('Set up {name}', { name })}
      </Button>
      {read && <p className="text-[12px] text-secondary">{queryCardDetail(read.id)}</p>}
    </>
  )
}

function ServiceCards({ grid, services }: { grid: CatalogGridState; services: Service[] }) {
  return services.map((service) => (
    <ServiceRow
      key={service.slug}
      slug={service.slug}
      name={service.name}
      text={service.text}
      logo={
        <ConnectionLogo
          teamId={grid.teamId}
          toolkit={service.slug}
          name={service.name}
          logoUrl={service.logoUrl}
          size={20}
          lazyImage
        />
      }
      accounts={accountsLines(grid.accountsOf(service.slug))}
      onActivate={() => grid.open(service)}
    />
  ))
}

function ShowMore({ grid, id, more }: { grid: CatalogGridState; id: CategoryPick; more: number }) {
  if (more === 0) return null

  return (
    <div className="col-span-full px-2 pt-1">
      <Button type="button" variant="ghost" size="sm" onClick={() => grid.pick(id)}>
        {t('Show {n} more', { n: more })}
      </Button>
    </div>
  )
}

/** The catalog services filed in one category of the grid, after its native cards. */
export function CatalogCategoryCards({
  grid,
  category,
}: {
  grid: CatalogGridState
  category: PluginCategoryId
}) {
  const { services, more } = grid.shownIn(category)

  return (
    <>
      <ServiceCards grid={grid} services={services} />
      <ShowMore grid={grid} id={category} more={more} />
    </>
  )
}

/**
 * What no category takes, under "More services"; the administrator-only list of services that
 * still need setup; and a service's accounts once it is opened.
 */
export function CatalogGrid({
  grid,
  showRest = true,
}: {
  grid: CatalogGridState
  /** False while the category filter shows another category. */
  showRest?: boolean
}) {
  const { caps, pages, detail } = grid

  if (!caps) return null
  const waiting = grid.pending.length + grid.adminCards.length
  const rest = grid.shownIn('more')

  return (
    <>
      {showRest && rest.services.length > 0 && (
        <section>
          <h2 className="mb-1.5 border-b border-line-control/55 pb-2.5 text-[13px] font-medium text-main">
            {t('More services')}
          </h2>
          <div className={CATALOG_GRID}>
            <ServiceCards grid={grid} services={rest.services} />
            <ShowMore grid={grid} id="more" more={rest.more} />
          </div>
        </section>
      )}
      {grid.enabled && !grid.waitingToSearch && pages.hasNextPage && (
        <div className="flex justify-center">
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
          <div className="space-y-3 px-4 py-3">
            {detail.native && <NativeChoice grid={grid} slug={detail.slug} name={detail.name} />}
            <CatalogServiceAccounts
              teamId={grid.teamId}
              caps={caps}
              slug={detail.slug}
              keyed={detail.key}
              logoUrl={grid.logoOf(detail.slug)}
              busy={grid.busy}
              addLabel={
                detail.native
                  ? t('Connect with {name}', { name: t('Mexerica Plugins') })
                  : undefined
              }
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
