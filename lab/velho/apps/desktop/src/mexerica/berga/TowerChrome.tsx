import clsx from 'clsx'
import { RefreshCw, TowerControl } from 'lucide-react'

import { SearchBox } from '../../components/toolbar-search'
import { Button } from '../../components/ui/button'
import { IconButton } from '../../components/ui/icon-button'
import { AppSelect } from '../../components/ui/select'
import { t } from '../../i18n'
import { MexeriquinhaImage } from '../MexeriquinhaImage'

import { shortTime, tabLabel } from './labels'
import { EMPTY_FILTER, TOWER_TABS } from './tower-model'
import { TowerCompactFilters } from './TowerCompactFilters'

import type { ButtonVariant } from '../../components/ui/button'
import type { TowerFilter, TowerTab } from './tower-model'
import type { ReactNode } from 'react'

export function TowerNotice({ children }: { children: ReactNode }) {
  return (
    <div role="status" className="flex flex-1 items-center justify-center p-6 text-center">
      <div className="flex max-w-sm flex-col items-center gap-3 text-[13px] text-secondary">
        {children}
      </div>
    </div>
  )
}

export function TowerUnavailable() {
  return (
    <TowerNotice>
      <TowerControl aria-hidden className="size-6 text-tertiary" />
      {t('The Control tower is not available on this server.')}
    </TowerNotice>
  )
}

export function TowerLoadMore({
  tower,
}: {
  tower: { hasNextPage: boolean; isFetchingNextPage: boolean; fetchNextPage: () => unknown }
}) {
  if (!tower.hasNextPage) return null

  return (
    <div className="flex justify-center pt-3">
      <Button
        size="sm"
        variant="secondary"
        disabled={tower.isFetchingNextPage}
        onClick={() => void tower.fetchNextPage()}
      >
        {t('Load more')}
      </Button>
    </div>
  )
}

export function TowerHeader({
  counts,
  asOf,
  fetching,
  chatPending,
  chatVariant = 'primary',
  onRefresh,
  onChat,
  history,
}: {
  counts: Record<TowerTab, number>
  asOf: string
  fetching: boolean
  chatPending: boolean
  chatVariant?: ButtonVariant
  onRefresh: () => void
  onChat: () => void
  /** The history button, when the server has it. */
  history?: ReactNode
}) {
  return (
    <header className="flex flex-wrap items-center gap-x-3 gap-y-2 px-4 pb-2 pt-4 @[40rem]:px-5">
      <div className="min-w-0 flex-1">
        <h1 className="flex items-center gap-2 text-lg font-semibold text-primary">
          <TowerControl aria-hidden className="size-5 text-secondary" strokeWidth={1.75} />
          {t('Control tower')}
        </h1>
        <p className="mt-0.5 text-[12.5px] text-secondary">
          {[
            counts.needs > 0 &&
              (counts.needs === 1
                ? t('1 waiting for you|tower')
                : t('{n} waiting for you|tower', { n: counts.needs })),
            counts.active > 0 &&
              (counts.active === 1
                ? t('1 in progress|tower')
                : t('{n} in progress|tower', { n: counts.active })),
            counts.blocked > 0 &&
              (counts.blocked === 1
                ? t('1 blocked|tower')
                : t('{n} blocked|tower', { n: counts.blocked })),
          ]
            .filter(Boolean)
            .join(' · ')}
        </p>
      </div>
      <span className="text-[12px] text-tertiary" aria-live="polite">
        {asOf ? t('Updated {time}', { time: shortTime(asOf) }) : ''}
      </span>
      <IconButton
        label={t('Refresh')}
        icon={<RefreshCw aria-hidden className={clsx(fetching && 'animate-spin')} />}
        disabled={fetching}
        onClick={onRefresh}
      />
      {history}
      <Button size="sm" variant={chatVariant} disabled={chatPending} onClick={onChat}>
        <MexeriquinhaImage art="berga" state="livre" size={20} className="size-5 object-contain" />
        {t('Chat with Berga')}
      </Button>
    </header>
  )
}

/** The needs-a-computer and stale-data bands under the header. */
export function TowerBanners({
  needsComputer,
  openComputers,
  stale,
  asOf,
  onRetry,
}: {
  needsComputer: boolean
  openComputers: (() => void) | undefined
  stale: boolean
  asOf: string
  onRetry: () => void
}) {
  return (
    <>
      {needsComputer && (
        <div
          role="status"
          className="mx-4 mb-2 flex flex-wrap items-center gap-2 rounded-lg border border-line-control/70 bg-surface-raised px-3 py-2 text-[12.5px] @[40rem]:mx-5"
        >
          <span className="min-w-0 flex-1 text-secondary">
            {t(
              'Berga needs a computer with an AI account to chat. The Control tower works without AI.',
            )}
          </span>
          {openComputers && (
            <Button size="xs" onClick={openComputers}>
              {t('Connect a computer')}
            </Button>
          )}
        </div>
      )}
      {stale && (
        <div
          role="status"
          className="mx-4 mb-2 flex items-center gap-2 rounded-lg bg-status-warning/10 px-3 py-2 text-[12.5px] text-primary @[40rem]:mx-5"
        >
          <span className="min-w-0 flex-1">
            {t('Could not refresh. Showing what was confirmed at {time}.', {
              time: shortTime(asOf) || '—',
            })}
          </span>
          <Button size="xs" variant="secondary" onClick={onRetry}>
            {t('Retry')}
          </Button>
        </div>
      )}
    </>
  )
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
      className="flex gap-1 overflow-x-auto border-b border-line-control/60 px-4 @[40rem]:px-5"
    >
      {TOWER_TABS.map((each) => (
        <button
          key={each}
          type="button"
          role="tab"
          aria-selected={tab === each}
          onClick={() => onTab(each)}
          className={clsx(
            '-mb-px flex h-9 shrink-0 cursor-pointer items-center gap-1.5 border-b-2 px-2 text-[13px] outline-none focus-visible:ring-2 focus-visible:ring-line-focus',
            tab === each
              ? 'border-action-primary font-semibold text-primary'
              : 'border-transparent text-secondary hover:text-primary',
          )}
        >
          {tabLabel(each)}
          <span className="rounded bg-surface-sunken px-1 text-[11px] tabular-nums text-secondary">
            {counts[each]}
          </span>
        </button>
      ))}
    </div>
  )
}

/** The state tabs, the search and the executor and origin filters. */
export function TowerFilters({
  filter,
  counts,
  names,
  change,
  setFilter,
  compact = false,
}: {
  filter: TowerFilter
  counts: Record<TowerTab, number>
  names: ReadonlyMap<string, string>
  change: (next: Partial<TowerFilter>) => void
  setFilter: (filter: TowerFilter) => void
  compact?: boolean
}) {
  if (compact)
    return <TowerCompactFilters filter={filter} counts={counts} names={names} change={change} />

  const filtering =
    filter.query !== '' || filter.botId !== '' || filter.source !== '' || filter.tab !== 'all'
  const executors = [...names].toSorted((a, b) => a[1].localeCompare(b[1]))

  return (
    <>
      <TowerTabs tab={filter.tab} counts={counts} onTab={(tab) => change({ tab })} />
      <div className="flex flex-wrap items-center gap-2 px-4 py-2 @[40rem]:px-5">
        <div className="w-full @[40rem]:w-60">
          <SearchBox
            fill
            filter={filter.query}
            onFilterChange={(query) => change({ query })}
            label={t('Search work')}
          />
        </div>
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
    </>
  )
}
