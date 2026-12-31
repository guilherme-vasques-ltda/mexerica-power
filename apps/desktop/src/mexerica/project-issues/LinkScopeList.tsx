import { Radio } from '@base-ui/react/radio'
import { RadioGroup } from '@base-ui/react/radio-group'
import { useInfiniteQuery } from '@tanstack/react-query'
import { Box, Users } from 'lucide-react'
import { useState } from 'react'

import { Button } from '../../components/ui/button'
import { t } from '../../i18n'
import { queryClient } from '../../lib/query/client'

import { readOptions } from './options'
import { issueKeys } from './queries'

import type { Where } from './queries'

/** The teams or the Linear projects one account sees, a page at a time. */
export function LinkScopeList({
  at,
  accountId,
  kind,
  value,
  onChange,
  className,
}: {
  at: Where
  accountId: string
  kind: 'team' | 'project'
  value: string
  onChange: (id: string) => void
  className: string
}) {
  const [search, setSearch] = useState('')
  const field = kind === 'team' ? 'teams' : 'projects'
  const pages = useInfiniteQuery(
    {
      queryKey: [...issueKeys.all(at), 'options', accountId, kind],
      queryFn: ({ pageParam }) =>
        readOptions(
          at,
          accountId,
          pageParam ? { [kind === 'team' ? 'teamsAfter' : 'projectsAfter']: pageParam } : {},
        ),
      initialPageParam: '',
      getNextPageParam: (page) => page[field]?.nextCursor ?? undefined,
    },
    queryClient,
  )
  const all = pages.data?.pages.flatMap((page) => page[field]?.nodes ?? []) ?? []
  const shown = all.filter((each) => each.name.toLowerCase().includes(search.trim().toLowerCase()))
  const Icon = kind === 'team' ? Users : Box

  return (
    <div className="grid gap-1.5">
      <input
        type="search"
        value={search}
        onChange={(event) => setSearch(event.target.value)}
        aria-label={t('Search')}
        placeholder={t('Search')}
        className={`h-9 ${className}`}
      />
      {pages.isPending ? (
        <p role="status" className="text-tertiary">
          {t('Loading…')}
        </p>
      ) : pages.isError ? (
        <Button variant="secondary" size="sm" onClick={() => void pages.refetch()}>
          {t('Try again')}
        </Button>
      ) : shown.length === 0 ? (
        <p className="text-tertiary">{t('Nothing found.')}</p>
      ) : (
        <RadioGroup
          aria-label={kind === 'team' ? t('One team') : t('One project')}
          value={value}
          onValueChange={onChange}
          className="grid max-h-48 overflow-y-auto scrollbar-thin"
        >
          {shown.map((each) => (
            <Radio.Root
              key={each.id}
              value={each.id}
              className="group flex min-h-11 cursor-pointer items-center gap-2.5 rounded-lg px-2 text-start outline-none hover:bg-state-hover focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-line-focus data-[checked]:bg-state-selected"
            >
              <Icon className="h-4 w-4 shrink-0 text-secondary" aria-hidden />
              <span className="min-w-0 flex-1 truncate text-main">
                {each.name}
                {'key' in each && typeof each.key === 'string' && (
                  <span className="ps-2 text-tertiary">{each.key}</span>
                )}
              </span>
              <span
                aria-hidden
                className="grid h-4 w-4 shrink-0 place-items-center rounded-full border-[1.5px] border-current text-tertiary group-data-[checked]:border-action-primary"
              >
                <span className="h-2 w-2 rounded-full group-data-[checked]:bg-action-primary" />
              </span>
            </Radio.Root>
          ))}
        </RadioGroup>
      )}
      {pages.hasNextPage && (
        <Button
          variant="ghost"
          size="sm"
          disabled={pages.isFetchingNextPage}
          onClick={() => void pages.fetchNextPage()}
        >
          {t('Load more')}
        </Button>
      )}
    </div>
  )
}
