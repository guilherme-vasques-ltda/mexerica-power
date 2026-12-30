import { useMutation, useQuery } from '@tanstack/react-query'
import { CalendarCheck } from 'lucide-react'
import { useState } from 'react'

import { parseAtlasError } from '../../../api/errors'
import { Button } from '../../../components/ui/button'
import { AppSelect } from '../../../components/ui/select'
import { toast } from '../../../components/ui/toast'
import { t } from '../../../i18n'
import { queryClient } from '../../../lib/query/client'
import { queryKeys } from '../../../lib/query/keys'

import { OUTCOME_DAYS, outcomePeriod } from '../../../../shared/mexerica/page-outcomes'
import { pageExpired } from '../../../../shared/mexerica/pages'

import { ReviewOutcome } from './ReviewOutcome'
import { StartOutcome } from './StartOutcome'
import { formatDate, updatedSeconds } from './time'

import type {
  OutcomeDay,
  PageOutcome,
  ReviewInput,
} from '../../../../shared/mexerica/page-outcomes'
import type { ListedPage, PagesOp } from '../../../../shared/mexerica/pages'

type Write = Extract<PagesOp, { kind: 'startOutcome' | 'saveOutcome' }>
type Dialog = { track: ListedPage } | { row: PageOutcome; day: OutcomeDay }
const needsPreview = (error: unknown) =>
  parseAtlasError(error).code === 'pages_outcome_preview_changed'

export function PageOutcomes({
  pages,
  now,
  userId,
}: {
  pages: ListedPage[]
  now: number
  userId: string
}) {
  const [dialog, setDialog] = useState<Dialog>()
  const key = queryKeys.pageOutcomes(userId)
  const list = useQuery(
    { queryKey: key, queryFn: () => window.api.mexericaPages({ kind: 'outcomes' }) },
    queryClient,
  )
  const write = useMutation(
    {
      mutationFn: (op: Write) => window.api.mexericaPages(op),
      onSuccess: (saved, op) => {
        queryClient.setQueryData<{ outcomes: PageOutcome[] }>(key, (previous) => ({
          outcomes: [saved, ...(previous?.outcomes ?? []).filter(({ id }) => id !== saved.id)],
        }))
        setDialog(op.kind === 'saveOutcome' ? { row: saved, day: op.input.day } : undefined)
      },
      onError: (error) =>
        toast.apiError(
          t('Could not save'),
          error,
          needsPreview(error)
            ? { safeDescription: () => t('The result changed. Review it again.') }
            : { fallback: t('Check your connection and try again.') },
        ),
    },
    queryClient,
  )
  const rows = list.data?.outcomes ?? []
  const tracks = pages.filter(
    (page) =>
      page.visibility === 'link' &&
      page.origin &&
      !page.deleting &&
      !pageExpired(page, now) &&
      !rows.some(
        ({ target }) =>
          target.id === page.id &&
          target.version === page.version &&
          target.updated === updatedSeconds(page),
      ),
  )
  const [picked, setPicked] = useState('')
  const selected = tracks.find(({ id }) => id === picked)
  const schedule = rows
    .flatMap((row) =>
      OUTCOME_DAYS.map((day) => ({
        row,
        day,
        review: row.reviews?.[day],
        due: outcomePeriod(row.target.updated, day).end,
      })),
    )
    .sort((a, b) => Number(Boolean(a.review)) - Number(Boolean(b.review)) || a.due - b.due)

  async function settleReview(id: string, input: ReviewInput) {
    try {
      await write.mutateAsync({ kind: 'saveOutcome', id, input })

      return false
    } catch (error) {
      return needsPreview(error)
    }
  }

  return (
    <section className="flex flex-col gap-3" aria-label={t('Page checks')}>
      <h3 className="flex items-center gap-2 text-[14px] font-semibold text-primary">
        <CalendarCheck aria-hidden className="size-4 text-link" />
        {t('Page checks')}
      </h3>
      {list.isPending && (
        <p role="status" className="text-[13px] text-secondary">
          {t('Loading…')}
        </p>
      )}
      {list.isError && (
        <div className="flex items-center gap-2 text-[13px] text-secondary">
          {t('Could not load your pages.')}
          <Button variant="secondary" size="xs" onClick={() => void list.refetch()}>
            {t('Try again')}
          </Button>
        </div>
      )}
      {list.data && (
        <SetupRow
          tracks={tracks}
          picked={picked}
          setPicked={setPicked}
          start={() => selected && setDialog({ track: selected })}
        />
      )}
      {schedule.length > 0 && (
        <ul className="m-0 list-none space-y-1 p-0">
          {schedule.map(({ row, day, review, due }) => (
            <li
              key={`${row.id}:${day}`}
              className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 py-1"
            >
              <div className="min-w-0">
                <p className="text-[13px] font-medium text-primary">
                  {row.target.title} · {t('Version')} {row.target.version}
                </p>
                <p className="text-[12px] text-secondary">
                  {t('Check after {days} days', { days: day })} · {formatDate(due)} ·{' '}
                  {review ? t('Complete') : due <= now ? t('Pending') : t('Waiting')}
                </p>
              </div>
              {(review || due <= now) && (
                <Button variant="secondary" size="xs" onClick={() => setDialog({ row, day })}>
                  {review ? t('Check results') : t('Review')}
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
      {dialog &&
        ('track' in dialog ? (
          <StartOutcome
            target={dialog.track}
            pages={pages}
            now={now}
            busy={write.isPending}
            close={() => setDialog(undefined)}
            save={(input) => write.mutate({ kind: 'startOutcome', input })}
          />
        ) : (
          <ReviewOutcome
            row={dialog.row}
            day={dialog.day}
            busy={write.isPending}
            close={() => setDialog(undefined)}
            save={(input) => settleReview(dialog.row.id, input)}
          />
        ))}
    </section>
  )
}

function SetupRow({
  tracks,
  picked,
  setPicked,
  start,
}: {
  tracks: ListedPage[]
  picked: string
  setPicked: (id: string) => void
  start: () => void
}) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      {tracks.length > 0 ? (
        <>
          <AppSelect
            value={picked}
            onValueChange={setPicked}
            ariaLabel={t('Page')}
            placeholder={t('Page')}
            options={tracks.map(({ id, title }) => ({ value: id, label: title }))}
          />
          <Button
            variant="secondary"
            size="sm"
            disabled={!tracks.some(({ id }) => id === picked)}
            onClick={start}
          >
            {t('Track page results')}
          </Button>
        </>
      ) : (
        <p className="text-[13px] text-secondary">{t('No pages available to track.')}</p>
      )}
    </div>
  )
}
