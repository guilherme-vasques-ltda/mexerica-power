import { useInfiniteQuery } from '@tanstack/react-query'
import { FileCode, Lock, Search } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'

import { accountLeft } from '../../app/accountStorage'
import { useDebouncedValue } from '../../components/agent/panel/historyPageHooks'
import { chatTime } from '../../components/sidebar/chat-preview'
import { Button } from '../../components/ui/button'
import { fieldClass } from '../../components/ui/input-group'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'
import { queryClient } from '../../lib/query/client'
import { queryKeys } from '../../lib/query/keys'
import { LoadFailed } from '../../views/settings/shared'
import { deviceOff, toastDeviceOff } from '../files/use-storage-place'
import { previewLink } from '../prototypes/reference'

import { matchingPrivatePages } from './page-search'
import { PageThumbnail } from './PageThumbnail'

import type { PrivatePage } from '../../../shared/mexerica/page-library'
import type { OpenLink } from '../../components/agent/panel/LocalUrlChip'

export function PrivatePages({
  teamId,
  userId,
  onOpen,
}: {
  teamId: string
  userId: string
  onOpen?: OpenLink
}) {
  const [query, setQuery] = useState('')
  const [opening, setOpening] = useState(false)
  const active = useRef(false)
  const list = useInfiniteQuery(
    {
      queryKey: queryKeys.privatePages(teamId, userId),
      queryFn: ({ pageParam }) =>
        window.api.mexericaPages({ kind: 'library', teamId, after: pageParam }),
      initialPageParam: undefined as string | undefined,
      getNextPageParam: (page) => page.next,
      refetchOnMount: 'always',
    },
    queryClient,
  )

  useEffect(() => {
    active.current = true

    return () => {
      active.current = false
    }
  }, [])

  async function open(page: PrivatePage) {
    setOpening(true)
    try {
      const { version, fileId, sha256, canComment } = page
      const url = await previewLink(page, { version, fileId, sha256, canComment }, fileId)

      if (active.current && !accountLeft() && !onOpen?.(url, false))
        toast.error(t('Could not open in browser'))
    } catch (error) {
      if (!active.current || accountLeft()) return
      if (deviceOff(error)) toastDeviceOff()
      else toast.apiError(t('Could not open in browser'), error, { fallback: t('Try again.') })
    } finally {
      if (active.current) setOpening(false)
    }
  }

  const unique = new Map<string, PrivatePage>()

  for (const group of list.data?.pages ?? []) {
    for (const page of group.pages) {
      const key = `${page.botId}:${page.artifactId}`

      if (!unique.has(key)) unique.set(key, page)
    }
  }
  const pages = [...unique.values()]
  const shown = matchingPrivatePages(pages, query)

  const settledQuery = useDebouncedValue(query.trim(), 200)
  const { isFetching, isError, hasNextPage, fetchNextPage } = list
  const seeking =
    Boolean(settledQuery) && settledQuery === query.trim() && !shown.length && hasNextPage

  useEffect(() => {
    if (seeking && !isFetching && !isError) void fetchNextPage({ cancelRefetch: false })
  }, [seeking, isFetching, isError, fetchNextPage])

  if (list.isPending)
    return (
      <p role="status" className="text-[13px] text-secondary">
        {t('Loading…')}
      </p>
    )
  if (list.isError && !list.isFetchNextPageError)
    return (
      <LoadFailed message={t('Could not load your pages.')} onRetry={() => void list.refetch()} />
    )

  return (
    <div className="space-y-4">
      {(pages.length > 0 || list.hasNextPage) && (
        <label className="relative block max-w-sm">
          <span className="sr-only">{t('Search by title or Agent')}</span>
          <Search
            aria-hidden
            className="pointer-events-none absolute top-1/2 start-2.5 size-3.5 -translate-y-1/2 text-tertiary"
          />
          <input
            type="search"
            className={`${fieldClass} h-9 w-full pe-3 ps-8 text-[13px]`}
            placeholder={t('Search by title or Agent')}
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
        </label>
      )}
      {!list.hasNextPage && shown.length === 0 && (
        <p role="status" className="py-4 text-[13px] text-secondary">
          {pages.length ? t('Nothing matches.') : t('No pages saved in this team yet.')}
        </p>
      )}
      {shown.length > 0 && (
        <ul className="m-0 grid list-none grid-cols-[repeat(auto-fit,minmax(min(100%,15rem),1fr))] gap-3 p-0">
          {shown.map((page) => (
            <li key={`${page.botId}:${page.artifactId}`} className="min-w-0">
              <Button
                variant="secondary"
                className="h-auto w-full flex-col items-stretch gap-0 overflow-hidden p-0 text-start"
                disabled={!onOpen || opening}
                onClick={() => void open(page)}
              >
                <PageThumbnail
                  origin={page}
                  title={page.title}
                  className="relative grid aspect-[16/7] w-full place-items-center overflow-hidden bg-surface-sunken"
                  fallback={<FileCode className="size-6 text-tertiary" />}
                />
                <span className="grid gap-1 px-3 py-2.5">
                  <span className="flex min-w-0 items-center gap-2">
                    <Lock aria-label={t('Only you')} className="size-3.5 shrink-0 text-link" />
                    <span className="truncate text-[14px] font-medium">{page.title}</span>
                  </span>
                  <span className="truncate text-[12px] font-normal text-secondary">
                    {page.agentName || t('Agent')} ·{' '}
                    {t('Version {version}', { version: String(page.version) })} ·{' '}
                    {chatTime(page.createdAt)}
                  </span>
                </span>
              </Button>
            </li>
          ))}
        </ul>
      )}
      {list.isFetchNextPageError && (
        <LoadFailed
          message={t('Could not load your pages.')}
          onRetry={() => void list.fetchNextPage()}
        />
      )}
      {list.hasNextPage && !list.isFetchNextPageError && (
        <div className="space-y-2">
          {query.trim() && (
            <p role="status" className="text-[13px] text-secondary">
              {seeking ? t('Searching…') : t('Search covers loaded pages.')}
            </p>
          )}
          <Button
            variant="secondary"
            size="sm"
            disabled={list.isFetching}
            onClick={() => void list.fetchNextPage()}
          >
            {list.isFetchingNextPage ? t('Loading…') : t('Load more')}
          </Button>
        </div>
      )}
    </div>
  )
}
