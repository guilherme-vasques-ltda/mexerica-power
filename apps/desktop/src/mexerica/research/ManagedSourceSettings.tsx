import { useMutation, useQuery } from '@tanstack/react-query'
import { useState } from 'react'

import { Button } from '../../components/ui/button'
import { fieldClass } from '../../components/ui/input-group'
import { toast } from '../../components/ui/toast'
import { locale, t } from '../../i18n'
import { queryClient } from '../../lib/query/client'

import { researchKey } from './use-research'

import type { MonitoredSourceConfig, ResearchOp } from './window-api'

type SourceView = MonitoredSourceConfig & {
  revision: string
  attemptedAt?: string
  readAt?: string
  expiresAt?: string
  attemptFailed: boolean
}
type SourceMutation =
  Extract<ResearchOp, { kind: 'saveSource' }> | { kind: 'checkSource'; botId: string }
const unknownDate = () => t('Unknown')
const dateText = (value?: string) =>
  value && Number.isFinite(Date.parse(value))
    ? new Date(value).toLocaleString(locale)
    : unknownDate()

export function ManagedSourceSettings({ botId, userId }: { botId: string; userId: string }) {
  const key = [...researchKey(userId), 'managed-source', botId] as const
  const query = useQuery(
    {
      queryKey: key,
      queryFn: async () =>
        (await window.api.mexericaResearch({ kind: 'source', botId })) as SourceView | null,
      staleTime: 0,
      retry: false,
      gcTime: 0,
    },
    queryClient,
  )
  const mutation = useMutation(
    {
      mutationFn: async (op: SourceMutation) =>
        (await window.api.mexericaResearch(op)) as SourceView | null,
      onSuccess: (value) => queryClient.setQueryData(key, value),
      onError: (error) =>
        toast.apiError(t('Could not check'), error, { fallback: t('Try again.') }),
      onSettled: () => queryClient.invalidateQueries({ queryKey: key }),
    },
    queryClient,
  )

  if (query.isError)
    return (
      <Button size="sm" variant="secondary" onClick={() => void query.refetch()}>
        {t('Try again')}
      </Button>
    )
  if (query.isPending) return <p className="text-secondary">{t('Loading…')}</p>

  return (
    <EditSource
      key={query.data?.revision ?? 'new'}
      source={query.data}
      pending={mutation.isPending}
      save={(source) =>
        mutation.mutate({
          kind: 'saveSource',
          botId,
          revision: query.data?.revision ?? null,
          source,
        })
      }
      check={() => mutation.mutate({ kind: 'checkSource', botId })}
    />
  )
}

function EditSource({
  source,
  pending,
  save,
  check,
}: {
  source: SourceView | null
  pending: boolean
  save: (next: MonitoredSourceConfig | null) => void
  check: () => void
}) {
  const [url, setUrl] = useState(source?.url ?? '')
  const [refresh, setRefresh] = useState(String(source?.refreshHours ?? 24))
  const [valid, setValid] = useState(String(source?.validHours ?? 24))
  const refreshHours = Number(refresh)
  const validHours = Number(valid)
  const canSave =
    url.trim().startsWith('https://') &&
    Number.isInteger(refreshHours) &&
    Number.isInteger(validHours) &&
    refreshHours >= 1 &&
    refreshHours <= validHours &&
    validHours <= 168
  const changed =
    !source ||
    source.url !== url ||
    source.refreshHours !== refreshHours ||
    source.validHours !== validHours

  return (
    <form
      className="space-y-2 text-[13px]"
      onSubmit={(event) => {
        event.preventDefault()
        if (canSave && changed && !pending) save({ url, refreshHours, validHours })
      }}
    >
      <label className="block">
        {t('Public link')}
        <input
          className={`${fieldClass} mt-1 w-full px-3 py-2`}
          dir="ltr"
          type="url"
          maxLength={768}
          value={url}
          onChange={(event) => setUrl(event.target.value)}
        />
      </label>
      <div className="grid gap-2 sm:grid-cols-2">
        {[
          { label: t('Read interval in hours'), value: refresh, set: setRefresh },
          { label: t('Validity in hours'), value: valid, set: setValid },
        ].map(({ label, value, set }) => (
          <label className="block" key={label}>
            {label}
            <input
              className={`${fieldClass} mt-1 w-full px-3 py-2`}
              type="number"
              min={1}
              max={168}
              value={value}
              onChange={(event) => set(event.target.value)}
            />
          </label>
        ))}
      </div>
      {source && (
        <div role="status" className="space-y-1 text-secondary">
          <p>{t('Last read: {date}', { date: dateText(source.readAt) })}</p>
          <p>{t('Last attempt: {date}', { date: dateText(source.attemptedAt) })}</p>
          {source.attemptFailed && <p>{t('Could not check')}</p>}
        </div>
      )}
      <div className="flex flex-wrap gap-2">
        <Button type="submit" size="sm" disabled={!canSave || !changed || pending}>
          {t('Save')}
        </Button>
        {source && (
          <>
            <Button type="button" size="sm" variant="secondary" disabled={pending} onClick={check}>
              {t('Check now')}
            </Button>
            <Button
              type="button"
              size="sm"
              variant="ghost"
              disabled={pending}
              onClick={() => save(null)}
            >
              {t('Remove')}
            </Button>
          </>
        )}
      </div>
    </form>
  )
}
