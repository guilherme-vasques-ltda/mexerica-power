import clsx from 'clsx'
import { useEffect, useRef } from 'react'

import { t } from '../../i18n'

import { isSource, shownFilters } from './searchFilter'
import { sourceLabel } from './sources/labels'

import type { SearchFilter, Tallies, Tally } from './searchFilter'
import type { SourceKey } from './sources/types'

const LABELS: Record<Exclude<SearchFilter, SourceKey>, () => string> = {
  all: () => t('All'),
  bots: () => t('Bots'),
  tasks: () => t('Tasks'),
  messages: () => t('Messages'),
  inbox: () => t('Inbox'),
}

const labelOf = (kind: SearchFilter) => (isSource(kind) ? sourceLabel(kind) : LABELS[kind]())
const countOf = ({ count, more }: Tally) => `${String(count)}${more ? '+' : ''}`

/** The kinds of result the unified search can be narrowed to, under its field. */
export function SearchFilterChips({
  filter,
  tallies = {},
  onFilter,
}: {
  filter: SearchFilter
  /** How many of each kind the search on screen found. */
  tallies?: Tallies
  onFilter: (next: SearchFilter) => void
}) {
  const chosen = useRef<HTMLButtonElement>(null)

  // Tab may choose a chip past the edge of the row.
  useEffect(() => {
    chosen.current?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' })
  }, [filter])

  // The faded edge says the row goes on; its padding keeps the last chip clear of it.
  return (
    <div
      role="group"
      aria-label={t('Filter results')}
      className="flex shrink-0 gap-1 overflow-x-auto scrollbar-none py-1.5 pr-8 pl-3 [mask-image:linear-gradient(to_right,black_calc(100%-32px),transparent)]"
    >
      {shownFilters(filter, tallies).map((kind) => {
        const tally = tallies[kind]

        return (
          <button
            key={kind}
            ref={filter === kind ? chosen : undefined}
            type="button"
            aria-pressed={filter === kind}
            onClick={() => onFilter(kind)}
            className={clsx(
              'flex shrink-0 items-center gap-1 rounded-md px-2 py-1 text-xs focus-visible:outline focus-visible:outline-2',
              filter === kind
                ? 'bg-state-selected text-main'
                : 'text-tertiary hover:bg-state-hover hover:text-main',
            )}
          >
            {labelOf(kind)}
            {tally && tally.count > 0 && (
              <span className="tabular-nums text-tertiary">{countOf(tally)}</span>
            )}
          </button>
        )
      })}
    </div>
  )
}
