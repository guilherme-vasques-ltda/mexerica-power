import clsx from 'clsx'
import { SlidersHorizontal } from 'lucide-react'
import { useState } from 'react'

import { SearchBox } from '../../components/toolbar-search'
import { Button } from '../../components/ui/button'
import { AppSelect } from '../../components/ui/select'
import { t } from '../../i18n'

import { tabLabel } from './labels'
import { EMPTY_FILTER, TOWER_TABS } from './tower-model'

import type { TowerFilter, TowerTab } from './tower-model'

function tabBadgeClass(tab: TowerTab, count: number, selected: boolean) {
  if (count > 0 && tab === 'needs') return 'bg-status-attention/20 text-status-attention'
  if (count > 0 && tab === 'blocked') return 'bg-status-danger/15 text-status-danger'

  return selected ? 'bg-surface-sunken text-primary' : 'bg-surface-sunken/80 text-secondary'
}

function TowerTabs({
  tab,
  counts,
  onTab,
}: {
  tab: TowerTab
  counts: Record<TowerTab, number>
  onTab: (tab: TowerTab) => void
}) {
  return (
    <div
      role="tablist"
      aria-label={t('Filter by state')}
      className="flex flex-wrap items-center gap-1"
    >
      {TOWER_TABS.map((each) => {
        const selected = tab === each

        return (
          <button
            key={each}
            type="button"
            role="tab"
            aria-selected={selected}
            onClick={() => onTab(each)}
            className={clsx(
              'flex h-8 shrink-0 cursor-pointer items-center gap-1.5 rounded-lg px-2.5 text-[12.5px] outline-none transition-colors focus-visible:ring-2 focus-visible:ring-line-focus',
              selected
                ? 'bg-surface-raised font-semibold text-primary shadow-sm ring-1 ring-line-control/70'
                : 'text-secondary hover:bg-state-hover hover:text-primary',
            )}
          >
            {tabLabel(each)}
            <span
              className={clsx(
                'rounded-full px-1.5 py-0.5 text-[11px] font-medium leading-none tabular-nums',
                tabBadgeClass(each, counts[each], selected),
              )}
            >
              {counts[each]}
            </span>
          </button>
        )
      })}
    </div>
  )
}

/** The state tabs, the search and collapsible executor/origin filters. */
export function TowerFilters({
  filter,
  counts,
  names,
  change,
  setFilter,
}: {
  filter: TowerFilter
  counts: Record<TowerTab, number>
  names: ReadonlyMap<string, string>
  change: (next: Partial<TowerFilter>) => void
  setFilter: (filter: TowerFilter) => void
}) {
  const [moreOpen, setMoreOpen] = useState(false)
  const extraCount = Number(filter.botId !== '') + Number(filter.source !== '')
  const showMore = moreOpen || extraCount > 0
  const filtering = filter.query !== '' || extraCount > 0 || filter.tab !== 'all'
  const executors = [...names].toSorted((a, b) => a[1].localeCompare(b[1]))

  return (
    <div className="border-b border-line-control/60 bg-surface-sunken/35 px-3 py-2.5 @[40rem]:px-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <TowerTabs tab={filter.tab} counts={counts} onTab={(tab) => change({ tab })} />
        <div className="flex w-full items-center gap-2 @[40rem]:w-auto">
          <div className="min-w-0 flex-1 @[40rem]:w-56">
            <SearchBox
              fill
              filter={filter.query}
              onFilterChange={(query) => change({ query })}
              label={t('Search work')}
            />
          </div>
          <Button
            size="sm"
            variant={showMore ? 'secondary' : 'ghost'}
            aria-expanded={showMore}
            onClick={() => setMoreOpen(!showMore)}
          >
            <SlidersHorizontal aria-hidden className="size-3.5" />
            {t('Filters')}
            {extraCount > 0 && (
              <span className="rounded-full bg-action-primary/15 px-1.5 text-[11px] font-semibold tabular-nums text-primary">
                {extraCount}
              </span>
            )}
          </Button>
        </div>
      </div>
      {showMore && (
        <div className="mt-2.5 flex flex-wrap items-center gap-2 border-t border-line-control/50 pt-2.5">
          <AppSelect
            size="sm"
            ariaLabel={t('Executor')}
            value={filter.botId}
            onValueChange={(botId) => change({ botId })}
            options={[
              { value: '', label: t('Every executor') },
              ...executors.map(([value, label]) => ({ value, label })),
            ]}
          />
          <AppSelect
            size="sm"
            ariaLabel={t('Origin')}
            value={filter.source}
            onValueChange={(source) => change({ source: source as TowerFilter['source'] })}
            options={[
              { value: '', label: t('Every origin') },
              { value: 'request', label: t('Requests') },
              { value: 'bot', label: t('Bot conversations') },
              { value: 'task', label: t('Tasks') },
            ]}
          />
          {filtering && (
            <Button size="xs" variant="ghost" onClick={() => setFilter(EMPTY_FILTER)}>
              {t('Clear filters')}
            </Button>
          )}
        </div>
      )}
    </div>
  )
}
