import { useMutation, useQuery } from '@tanstack/react-query'
import { Mail } from 'lucide-react'
import { useState } from 'react'

import { Button } from '../../components/ui/button'
import { fieldClass } from '../../components/ui/input-group'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'
import { queryKeys } from '../../lib/query/keys'
import { askHome, HomeError } from '../home/client'

type RoutineNoticeView = {
  configured: boolean
  active: boolean
  destination: { label: string; key: string } | null
  latest: 'queued' | 'sending' | 'sent' | 'failed' | 'cancelled' | 'limited' | null
}

const status = (state: RoutineNoticeView['latest']) => {
  if (state === 'sent') return t('Email sent')
  if (state === 'failed') return t('Delivery failed')
  if (state === 'cancelled') return t('Cancelled')
  if (state === 'limited') return t('Not sent: daily email limit reached')
  if (state === 'queued' || state === 'sending') return t('Waiting')

  return null
}

export function RoutineNoticeFields({
  teamId,
  triggerId,
  unsaved,
}: {
  teamId: string
  triggerId: string
  unsaved: boolean
}) {
  const [requested, setRequested] = useState<string | null>(null)
  const [code, setCode] = useState('')
  const operation = { kind: 'routineNotice' as const, triggerId }
  const query = useQuery({
    queryKey: [...queryKeys.team(teamId), 'routine-notice', triggerId],
    queryFn: async () => {
      try {
        return (await askHome(teamId, operation)) as RoutineNoticeView
      } catch (error) {
        if (error instanceof HomeError && (error.status === 404 || error.status === 403))
          return null
        throw error
      }
    },
    gcTime: 0,
  })
  const request = useMutation({
    mutationFn: (destinationKey: string) =>
      askHome(teamId, { ...operation, action: 'code', destinationKey }),
    onSuccess: (_response, key) => {
      setRequested(key)
      setCode('')
    },
    onError: (error) => {
      toast.apiError(t('Could not send the code'), error, {
        fallback: t('Check your connection and try again.'),
      })
    },
  })
  const change = useMutation({
    mutationFn: (destinationKey: string | null) =>
      askHome(teamId, { ...operation, action: 'set', destinationKey, code }),
    onSuccess: () => {
      setRequested(null)
      setCode('')

      return query.refetch()
    },
    onError: (error) => {
      void query.refetch()
      if (error instanceof HomeError && error.status === 400) {
        toast.error(t('Incorrect or expired code'))
      } else if (error instanceof HomeError && error.status === 409) {
        toast.error(t('Access changed. Review it again.'))
      } else
        toast.apiError(t('Could not save'), error, {
          fallback: t('Check your connection and try again.'),
        })
    },
  })
  const { data } = query

  if (query.isError && !data) {
    return (
      <Button type="button" variant="ghost" size="sm" onClick={() => void query.refetch()}>
        {t('Try again')}
      </Button>
    )
  }
  if (!data || (!data.configured && !data.destination)) return null
  const latest = data.active && status(data.latest)
  const pending = change.isPending || request.isPending
  const wantsCode = !!requested && requested === data.destination?.key
  const canEnable = !unsaved && !pending && !query.isFetching && !query.isError
  const confirm = () => {
    if (data.destination && canEnable && code.length === 6) change.mutate(data.destination.key)
  }

  return (
    <section className="space-y-2 text-sm">
      <p className="flex items-center gap-2 font-medium">
        <Mail size={16} className="text-action-primary" aria-hidden />
        {t('Email when done')}
      </p>
      <p className="text-xs text-secondary">
        {t('The email only says the result is ready. It respects Do not disturb.')}
      </p>
      {data.destination && (
        <p className="break-all text-xs">
          <bdi>{data.destination.label}</bdi>
        </p>
      )}
      {data.configured && !data.active && (
        <p role="status" className="text-xs text-status-warning">
          {data.destination
            ? t('Confirm your address again to get notices.')
            : t('Access changed. Review it again.')}
        </p>
      )}
      {data.active && !latest && <p className="text-xs text-secondary">{t('On')}</p>}
      {latest && (
        <p role="status" className="text-xs text-secondary">
          {latest}
        </p>
      )}
      {wantsCode && !data.active && (
        <p role="status" className="text-xs text-secondary">
          {t('We sent a code to your email.')}
        </p>
      )}
      {wantsCode && !data.active && (
        <label className="flex max-w-48 flex-col gap-1 text-xs">
          {t('Email code')}
          <input
            className={`${fieldClass} h-8 px-2 tabular-nums`}
            value={code}
            dir="ltr"
            inputMode="numeric"
            autoComplete="one-time-code"
            maxLength={6}
            onChange={(event) => setCode(event.currentTarget.value.replace(/\D/gu, ''))}
            onKeyDown={(event) => {
              if (event.key !== 'Enter') return

              event.preventDefault()
              confirm()
            }}
          />
        </label>
      )}
      <div className="flex flex-wrap gap-2">
        {data.destination && !data.active && (
          <Button
            type="button"
            variant="secondary"
            size="sm"
            disabled={!canEnable}
            onClick={() => data.destination && request.mutate(data.destination.key)}
          >
            {wantsCode ? t('Resend code') : t('Enable')}
          </Button>
        )}
        {wantsCode && !data.active && (
          <Button
            type="button"
            size="sm"
            disabled={!canEnable || code.length !== 6}
            onClick={confirm}
          >
            {t('Confirm')}
          </Button>
        )}
        {data.configured && (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            disabled={change.isPending}
            onClick={() => change.mutate(null)}
          >
            {t('Turn off')}
          </Button>
        )}
      </div>
    </section>
  )
}
