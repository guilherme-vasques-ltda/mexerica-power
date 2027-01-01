import { useMutation } from '@tanstack/react-query'
import { useState } from 'react'

import { Button } from '../../components/ui/button'
import { toast } from '../../components/ui/toast'
import { locale, t } from '../../i18n'
import { queryClient } from '../../lib/query/client'
import { queryKeys } from '../../lib/query/keys'
import { LoadFailed } from '../../views/settings/shared'

import { matchingPages } from '../pages/page-search'
import { pageExposure } from '../pages/page-exposure'
import { refreshPages } from '../pages/refreshPages'
import { ReviewNotice } from '../pages/ReviewNotice'
import { usePagesList } from '../pages/usePagesList'
import { changePageVisibility } from '../pages/visibility'
import { useClock } from '../skyberga/useClock'

import { ConfirmChange } from './ConfirmChange'
import { LinkActions } from './LinkActions'

import type { ListedPage, Publications } from '../../../shared/mexerica/pages'
import type { PageExposure } from '../pages/page-exposure'

const groups = () => ({
  public: t('Active public links'),
  pending: t('In review'),
  private: t('Only you'),
  expired: t('Expired'),
  deleting: t('Deletion incomplete'),
})

export function PagesLinksSection({
  userId,
  search,
  focusSearch,
}: {
  userId: string
  search: string
  focusSearch: () => void
}) {
  const list = usePagesList(userId)
  const now = useClock(Date.now, 30_000)
  const [selected, setSelected] = useState<ListedPage | null>(null)
  const makePrivate = useMutation(
    {
      mutationFn: (page: ListedPage) => changePageVisibility(page, 'private'),
      onError: (error) =>
        toast.apiError(t('Could not change who can open the page'), error, {
          fallback: t('Try again.'),
        }),
      onSettled: async (_, error, page) => {
        await refreshPages()
        const refreshed = queryClient.getQueryState<Publications>(queryKeys.pages(userId))
        const updated = refreshed?.data?.pages.find(({ id }) => id === page.id)

        if (!error) {
          if (
            refreshed?.status === 'success' &&
            updated?.visibility === 'private' &&
            !updated.deleting
          ) {
            toast.success(t('Page made private'))
          } else {
            toast.error(t('Could not confirm the change.'))
          }
        }
        setSelected(null)
        focusSearch()
      },
    },
    queryClient,
  )

  if (list.isError)
    return (
      <LoadFailed message={t('Could not load your pages.')} onRetry={() => void list.refetch()} />
    )
  if (!list.data)
    return (
      <p role="status" className="m-0 text-secondary">
        {t('Loading…')}
      </p>
    )

  const shown = matchingPages(list.data.pages, search, 'all')

  return (
    <div className="space-y-4">
      {Object.entries(groups()).map(([key, label]) => {
        const exposure = key as PageExposure
        const active = exposure === 'public'
        const pages = shown.filter((page) => pageExposure(page, now) === exposure)

        if (!active && pages.length === 0) return null

        return (
          <div key={key} className="space-y-2">
            <h4 className="m-0 text-[13px] font-medium">
              {label}
              {active && ` · ${pages.length.toLocaleString(locale)}`}
            </h4>
            {pages.length > 0 ? (
              <ul aria-label={label} className="m-0 list-none space-y-2 p-0">
                {pages.map((page) => (
                  <PageLinkRow
                    key={page.id}
                    page={page}
                    exposure={exposure}
                    onSelect={() => setSelected(page)}
                  />
                ))}
              </ul>
            ) : (
              <p role="status" className="m-0 text-secondary">
                {search.trim() ? t('Nothing matches.') : t('No pages with an active public link.')}
              </p>
            )}
          </div>
        )
      })}
      {selected && (
        <ConfirmChange
          name={selected.title}
          label={t('Make private')}
          note={
            selected.review?.status === 'pending'
              ? t(
                  'The public address will stop working and the change in review will be withdrawn. You will keep your page.',
                )
              : t('The public address will stop working. You will keep your page.')
          }
          pending={makePrivate.isPending}
          onClose={() => setSelected(null)}
          onConfirm={() => makePrivate.mutate(selected)}
        />
      )}
    </div>
  )
}

function PageLinkRow({
  page,
  exposure,
  onSelect,
}: {
  page: ListedPage
  exposure: PageExposure
  onSelect: () => void
}) {
  const active = exposure === 'public'

  return (
    <li className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-lg bg-surface-panel px-3 py-2">
      <div className="min-w-0 flex-1 basis-48">
        <div className="break-words font-medium">
          <bdi>{page.title}</bdi>
        </div>
        {page.visibility === 'link' && exposure !== 'deleting' && (
          <div className="break-all text-[12px] text-secondary">
            <bdi dir="ltr">{page.url}</bdi>
          </div>
        )}
        {page.expiresAt && (
          <div className="text-[12px] text-secondary">
            {t('Expires: {date}', {
              date: new Date(page.expiresAt * 1000).toLocaleDateString(locale),
            })}
          </div>
        )}
        {active && page.deleting && (
          <div className="text-[12px] text-warning">{t('Deletion incomplete')}</div>
        )}
        {active && page.review?.status === 'pending' ? (
          <div className="text-[12px] text-secondary">
            {t('The previous version stays public while the change is in review.')}
          </div>
        ) : (
          exposure !== 'pending' && exposure !== 'deleting' && <ReviewNotice review={page.review} />
        )}
      </div>
      {active && (
        <div className="flex flex-wrap items-center gap-2">
          <LinkActions url={page.url} name={page.title} />
          {!page.deleting && (
            <Button size="sm" variant="secondary" onClick={onSelect}>
              {t('Make private')}
            </Button>
          )}
        </div>
      )}
    </li>
  )
}
