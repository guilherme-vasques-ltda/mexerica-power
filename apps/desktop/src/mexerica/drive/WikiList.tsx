import { useQuery } from '@tanstack/react-query'
import { BookOpen, FileText, ChevronRight, RefreshCw } from 'lucide-react'
import { useState } from 'react'
import { useDebouncedValue } from '../../components/agent/panel/historyPageHooks'
import { IconButton } from '../../components/ui/icon-button'
import { locale, t } from '../../i18n'
import { queryClient } from '../../lib/query/client'
import { queryKeys } from '../../lib/query/keys'
import { LoadFailed } from '../../views/settings/shared'
import { DRIVE_RECHECK_MS } from './browser'
import { listDocuments } from './client'

export function WikiList({
  teamId,
  userId,
  wiki,
  open,
}: {
  teamId: string
  userId: string
  wiki: boolean
  open: (id: string) => void
}) {
  const [search, setSearch] = useState('')
  const query = useDebouncedValue(wiki ? search.trim() : '', 220)
  const key = [...queryKeys.team(teamId), 'drive', userId, 'list', wiki, 'coverage']
  const options = { staleTime: 0, gcTime: 0, retry: false }
  // Recheck the publication list even during a search. Only changed editions
  // need a new full-text search, which counts against the reader's quota.
  const catalog = useQuery(
    {
      ...options,
      queryKey: key,
      queryFn: () => listDocuments(teamId, wiki),
      refetchInterval: DRIVE_RECHECK_MS,
    },
    queryClient,
  )
  const editions = query && catalog.data?.map((doc) => [doc.id, doc.edition ?? doc.version])
  const hits = useQuery(
    {
      ...options,
      queryKey: [...key, query, editions],
      enabled: !!query && catalog.isSuccess,
      queryFn: () => listDocuments(teamId, true, query, true),
    },
    queryClient,
  )
  const docs = query && catalog.isSuccess ? hits : catalog
  const result = docs.isError || (wiki && query !== search.trim()) ? undefined : docs.data
  const unread = result && !Array.isArray(result) ? result.unread : undefined
  const partial = Boolean(wiki && query && result && unread !== 0)
  const entries = (Array.isArray(result) ? result : result?.items)?.filter(
    (doc) =>
      doc.scope === 'team' &&
      !doc.archived &&
      (wiki ||
        (!doc.template &&
          `${doc.title} ${doc.folder}`
            .toLocaleLowerCase()
            .includes(search.trim().toLocaleLowerCase()))),
  )
  const Icon = wiki ? BookOpen : FileText

  return (
    <div className="pt-4">
      <div className="mb-3 flex items-center gap-2">
        <input
          type="search"
          maxLength={256}
          aria-label={t('Search')}
          placeholder={t('Search')}
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          className="h-9 min-w-0 flex-1 rounded-lg border border-line-control bg-surface-sheet px-3 focus:border-line-focus"
        />
        <IconButton label={t('Refresh')} icon={<RefreshCw />} onClick={() => void docs.refetch()} />
      </div>
      {partial && (
        <div role="status" className="mb-3 flex items-center gap-2 text-xs text-secondary">
          {unread === undefined
            ? t('Search coverage unknown')
            : t('Wiki pages searched only by title: {count}', { count: unread })}
          <button
            className="text-action-primary hover:underline"
            disabled={docs.isFetching}
            onClick={() => void docs.refetch()}
          >
            {t('Try again')}
          </button>
        </div>
      )}
      {docs.isError ? (
        <LoadFailed
          message={t('Some items could not be loaded.')}
          onRetry={() => void docs.refetch()}
        />
      ) : !result ? (
        <p>{t('Loading…')}</p>
      ) : !entries?.length ? (
        <p className="py-10 text-center text-secondary">
          {partial ? t('Partial result') : search ? t('No results') : t('Nothing here yet')}
        </p>
      ) : (
        <ul className="divide-y divide-line-control">
          {entries.map((doc) => (
            <li key={doc.id}>
              <button
                className="flex w-full min-w-0 items-center gap-3 rounded-xl px-2 py-3 text-start hover:bg-state-hover focus-visible:ring-1 focus-visible:ring-line-focus"
                onClick={() => open(doc.id)}
              >
                <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-action-primary/10 text-action-primary">
                  <Icon aria-hidden className="size-4" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-medium">{doc.title}</span>
                  <span className="block truncate text-xs text-secondary">
                    {doc.folder && `${doc.folder} · `}
                    {new Date(doc.updatedAt).toLocaleDateString(locale, {
                      dateStyle: 'medium',
                    })}{' '}
                    · {t('Version')} {doc.version}
                  </span>
                </span>
                {!wiki && (
                  <span className="text-xs text-secondary">
                    {doc.publishedVersion === doc.version
                      ? t('Published')
                      : doc.publishedVersion
                        ? t('Changes')
                        : t('Draft')}
                  </span>
                )}
                <ChevronRight
                  aria-hidden
                  className="size-4 shrink-0 text-tertiary rtl:rotate-180"
                />
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
