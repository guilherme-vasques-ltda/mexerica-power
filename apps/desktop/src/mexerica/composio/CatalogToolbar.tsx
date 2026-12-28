import clsx from 'clsx'
import { LayoutGrid, List, X } from 'lucide-react'

import { IconButton } from '../../components/ui/icon-button'
import { t } from '../../i18n'
import { OriginFilter } from '../connectors/OriginFilter'

import { CARD_VIEWS } from './browse-card'
import { STICKY_HEADER } from './use-header-height'

import type { CardView } from './browse-card'
import type { CatalogGridState } from './use-catalog-grid'
import type { ReactNode, Ref } from 'react'

const viewLabel = (view: CardView) =>
  view === 'all' ? t('All') : view === 'connected' ? t('Connected|tab') : t('Shared|tab')

export function CatalogToolbar({
  grid,
  total,
  search,
  clear,
  manage,
  measure,
}: {
  grid: CatalogGridState
  total: (view: CardView) => number
  search?: ReactNode
  clear?: () => void
  manage?: () => void
  measure: Ref<HTMLElement>
}) {
  return (
    <header ref={measure} className={STICKY_HEADER}>
      <div className="flex flex-wrap-reverse items-center justify-between gap-x-4 border-b border-line-control/60">
        <div
          role="tablist"
          aria-label={t('Connectors')}
          className="flex max-w-full gap-5 overflow-x-auto"
        >
          {CARD_VIEWS.map((view) => (
            <button
              type="button"
              key={view}
              role="tab"
              aria-selected={grid.view === view}
              tabIndex={grid.view === view ? 0 : -1}
              onKeyDown={(event) => {
                const rtl = getComputedStyle(event.currentTarget).direction === 'rtl'
                const step = { ArrowLeft: rtl ? 1 : -1, ArrowRight: rtl ? -1 : 1 }[event.key]
                const index =
                  event.key === 'Home'
                    ? 0
                    : event.key === 'End'
                      ? CARD_VIEWS.length - 1
                      : step
                        ? (CARD_VIEWS.indexOf(view) + step + CARD_VIEWS.length) % CARD_VIEWS.length
                        : -1

                if (index < 0) return
                event.preventDefault()
                event.currentTarget.parentElement?.querySelectorAll('button')[index]?.focus()
                grid.setView(CARD_VIEWS[index])
              }}
              onClick={() => grid.setView(view)}
              className={clsx(
                'flex min-h-12 shrink-0 items-center gap-2 border-b-2 text-[14px] focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-line-focus',
                grid.view === view
                  ? 'border-action-primary font-semibold text-main'
                  : 'border-transparent text-secondary hover:text-main',
              )}
            >
              {viewLabel(view)}
              {(view === 'all' || grid.accountsKnown) && (
                <span className="rounded-md bg-state-hover px-1.5 text-[12px] tabular-nums text-secondary">
                  {total(view)}
                </span>
              )}
            </button>
          ))}
        </div>
        <div className="flex min-w-0 basis-[330px] grow items-center justify-end gap-1 py-2">
          <div className="min-w-0 flex-1 @[790px]:max-w-[300px]">{search}</div>
          {clear && <IconButton label={t('Clear search')} icon={<X />} onClick={clear} />}
          <OriginFilter
            value={grid.origin}
            onChange={grid.setOrigin}
            sort={grid.sort}
            onSort={grid.setSort}
          />
          <IconButton
            label={grid.list ? t('Grid') : t('List')}
            icon={grid.list ? <LayoutGrid /> : <List />}
            onClick={() => grid.setList(!grid.list)}
            size="lg"
          />
        </div>
      </div>
      {manage && grid.view !== 'all' && (
        <button
          type="button"
          className="mt-2 text-[13px] text-secondary hover:text-main"
          onClick={manage}
        >
          {t('Manage connections')}
        </button>
      )}
    </header>
  )
}
