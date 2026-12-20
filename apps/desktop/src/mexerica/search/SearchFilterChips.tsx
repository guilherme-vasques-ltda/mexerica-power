import clsx from 'clsx'

import { t } from '../../i18n'

import { SEARCH_FILTERS } from './searchFilter'

import type { SearchFilter } from './searchFilter'

const LABELS: Record<SearchFilter, () => string> = {
  all: () => t('All'),
  bots: () => t('Bots'),
  tasks: () => t('Tasks'),
  messages: () => t('Messages'),
  inbox: () => t('Inbox'),
}

/** The kinds of result the unified search can be narrowed to, under its field. */
export function SearchFilterChips({
  filter,
  onFilter,
}: {
  filter: SearchFilter
  onFilter: (next: SearchFilter) => void
}) {
  return (
    <div role="group" aria-label={t('Filter results')} className="flex shrink-0 gap-1 px-3 pb-2">
      {SEARCH_FILTERS.map((kind) => (
        <button
          key={kind}
          type="button"
          aria-pressed={filter === kind}
          onClick={() => onFilter(kind)}
          className={clsx(
            'rounded-md px-2 py-1 text-xs focus-visible:outline focus-visible:outline-2',
            filter === kind
              ? 'bg-state-selected text-main'
              : 'text-tertiary hover:bg-state-hover hover:text-main',
          )}
        >
          {LABELS[kind]()}
        </button>
      ))}
    </div>
  )
}
