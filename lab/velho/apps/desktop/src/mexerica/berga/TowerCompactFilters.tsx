import { Popover } from '@base-ui/react/popover'
import { ListFilter } from 'lucide-react'

import { SearchBox } from '../../components/toolbar-search'
import { Button } from '../../components/ui/button'
import { CountBadge } from '../../components/ui/count-badge'
import { AppSelect } from '../../components/ui/select'
import { t } from '../../i18n'

import { tabLabel } from './labels'
import { TOWER_TABS } from './tower-model'

import type { TowerFilter, TowerTab } from './tower-model'

/** The narrow rail filters: search and state stay visible, executor and origin sit in a popover. */
export function TowerCompactFilters({
  filter,
  counts,
  names,
  change,
}: {
  filter: TowerFilter
  counts: Record<TowerTab, number>
  names: ReadonlyMap<string, string>
  change: (next: Partial<TowerFilter>) => void
}) {
  const executors = [...names].toSorted((a, b) => a[1].localeCompare(b[1]))
  const active = Number(filter.botId !== '') + Number(filter.source !== '')

  return (
    <div className="flex flex-col gap-2 px-3 py-2">
      <SearchBox
        fill
        filter={filter.query}
        onFilterChange={(query) => change({ query })}
        label={t('Search work')}
      />
      <div className="flex items-center gap-2">
        <AppSelect
          size="sm"
          ariaLabel={t('Filter by state')}
          className="min-w-0 flex-1"
          triggerClassName="w-full"
          value={filter.tab}
          onValueChange={(tab) => change({ tab: tab as TowerTab })}
          options={TOWER_TABS.map((each) => ({
            value: each,
            label: `${tabLabel(each)} · ${String(counts[each])}`,
          }))}
        />
        <Popover.Root>
          <Popover.Trigger
            render={
              <Button
                type="button"
                size="sm"
                variant="secondary"
                className="shrink-0 gap-1.5 px-2"
              />
            }
          >
            <ListFilter aria-hidden className="size-3.5" />
            {t('Filters')}
            {active > 0 && <CountBadge count={active} size="sm" />}
          </Popover.Trigger>
          <Popover.Portal>
            <Popover.Positioner
              side="bottom"
              align="start"
              sideOffset={6}
              collisionPadding={12}
              className="z-floating"
            >
              <Popover.Popup
                aria-label={t('Filters')}
                className="w-72 max-w-[calc(100vw-24px)] rounded-xl border border-line-control/60 bg-surface-raised p-3 shadow-[shadow:var(--surface-shadow-raised)] outline-none"
              >
                <Popover.Title className="text-[13px] font-semibold text-primary">
                  {t('Filters')}
                </Popover.Title>
                <div className="mt-3 flex flex-col gap-3">
                  <div className="flex flex-col gap-1">
                    <span className="text-[12px] font-medium text-secondary">{t('Executor')}</span>
                    <AppSelect
                      size="sm"
                      ariaLabel={t('Executor')}
                      triggerClassName="w-full"
                      value={filter.botId}
                      onValueChange={(botId) => change({ botId })}
                      options={[
                        { value: '', label: t('Every executor') },
                        ...executors.map(([value, label]) => ({ value, label })),
                      ]}
                    />
                  </div>
                  <div className="flex flex-col gap-1">
                    <span className="text-[12px] font-medium text-secondary">{t('Origin')}</span>
                    <AppSelect
                      size="sm"
                      ariaLabel={t('Origin')}
                      triggerClassName="w-full"
                      value={filter.source}
                      onValueChange={(source) =>
                        change({ source: source as TowerFilter['source'] })
                      }
                      options={[
                        { value: '', label: t('Every origin') },
                        { value: 'request', label: t('Requests') },
                        { value: 'bot', label: t('Bot conversations') },
                        { value: 'task', label: t('Tasks') },
                      ]}
                    />
                  </div>
                </div>
                {active > 0 && (
                  <Button
                    size="xs"
                    variant="ghost"
                    className="mt-2 self-start"
                    onClick={() => change({ botId: '', source: '' })}
                  >
                    {t('Clear filters')}
                  </Button>
                )}
              </Popover.Popup>
            </Popover.Positioner>
          </Popover.Portal>
        </Popover.Root>
      </div>
    </div>
  )
}
