import { queryOptions, useMutation, useQuery } from '@tanstack/react-query'
import { useState } from 'react'

import { stockQuantityValid } from '../../../shared/mexerica/mail-follow-ups'
import { Button } from '../../components/ui/button'
import { fieldClass } from '../../components/ui/input-group'
import { toast } from '../../components/ui/toast'
import { locale, t } from '../../i18n'
import { queryClient } from '../../lib/query/client'

import { mailClient } from './client'
import { describeMailError } from './errors'
import { mailKeys } from './keys'

import type { FollowUpCard } from '../../../shared/mexerica/mail-follow-ups'
import type { MailScope } from './client'

const stockOptions = (scope: MailScope, card: FollowUpCard, sourceId: string) =>
  queryOptions({
    queryKey: mailKeys.stock(scope, card.accountId, card.messageId, card.version, sourceId),
    queryFn: () =>
      mailClient(scope).changeReminder({
        action: 'stockSource',
        accountId: card.accountId,
        messageId: card.messageId,
        version: card.version,
        sourceId,
      }),
    gcTime: 0,
    refetchOnMount: 'always',
    refetchOnWindowFocus: 'always',
  })

export function FollowUpStockRecord({
  scope,
  card,
  sourceId,
  close,
}: {
  scope: MailScope
  card: FollowUpCard
  sourceId: string
  close: () => void
}) {
  const query = useQuery(stockOptions(scope, card, sourceId), queryClient)
  const [entry, setEntry] = useState<{ quantity: string; revision: number }>()
  const record = query.data?.stockRecord
  const revision = record?.revision ?? 0
  const available = entry?.quantity ? Number(entry.quantity) : NaN
  const write = useMutation(
    {
      mutationFn: () =>
        mailClient(scope).changeReminder({
          action: 'recordStock',
          accountId: card.accountId,
          messageId: card.messageId,
          version: card.version,
          sourceId,
          available,
          revision,
        }),
      onSuccess: () => {
        void queryClient.invalidateQueries({ queryKey: mailKeys.reminders(scope) })
        toast.success(t('Saved'))
        close()
      },
      onError: (error) => {
        toast.apiError(t('Could not save'), error, {
          safeDescription: describeMailError,
          fallback: t('Check your connection and try again.'),
        })
        void query.refetch()
      },
    },
    queryClient,
  )

  return (
    <div className="space-y-2 rounded-lg border border-line-control p-3">
      {query.isFetching && <p role="status">{t('Loading…')}</p>}
      {query.isError && !query.isFetching && (
        <Button variant="secondary" onClick={() => void query.refetch()}>
          {t('Retry')}
        </Button>
      )}
      {query.isSuccess && !query.isFetching && (
        <>
          {record && (
            <p className="text-xs text-secondary">
              {t('Available after reservations')} · <bdi>{record.available}</bdi>{' '}
              <time dateTime={record.observedAt} className="mx-1">
                {new Date(record.observedAt).toLocaleString(locale)}
              </time>
            </p>
          )}
          <label className="block space-y-1 text-sm">
            {t('Available after reservations')}
            <input
              className={`${fieldClass} h-9`}
              type="number"
              min="0"
              max="1000000"
              step="1"
              value={entry?.quantity ?? ''}
              disabled={write.isPending}
              onChange={(event) => setEntry({ quantity: event.target.value, revision })}
            />
          </label>
          <Button
            size="sm"
            variant="secondary"
            disabled={
              write.isPending || entry?.revision !== revision || !stockQuantityValid(available, 0)
            }
            onClick={() => write.mutate()}
          >
            {t('Save')}
          </Button>
        </>
      )}
      <Button size="sm" variant="ghost" disabled={write.isPending} onClick={close}>
        {t('Cancel')}
      </Button>
    </div>
  )
}
