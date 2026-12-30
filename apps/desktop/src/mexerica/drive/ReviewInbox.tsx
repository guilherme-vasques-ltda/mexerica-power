import { useMutation, useQuery } from '@tanstack/react-query'
import { useEffect, useRef, useState } from 'react'

import { Button } from '../../components/ui/button'
import { AppSelect } from '../../components/ui/select'
import { toast } from '../../components/ui/toast'
import { locale, t } from '../../i18n'
import { queryClient } from '../../lib/query/client'

import { driveChoices, reviewAction } from './client'
import { ReviewRecord } from './ReviewRecord'
import { reviewKey as key } from './useDriveEnabled'

import type { DriveRequest } from './contract'

export function ReviewRequest({
  teamId,
  user,
  item,
  onOpen,
}: {
  teamId: string
  user: string
  item: DriveRequest
  onOpen: (id: string) => void
}) {
  const [choose, show] = useState(false)
  const [bot, setBot] = useState('')
  const active = useRef(true)

  useEffect(() => {
    active.current = true

    return () => {
      active.current = false
    }
  }, [])
  const bots = useQuery(
    {
      queryKey: [...key(teamId, user), 'bots'],
      queryFn: () => driveChoices(teamId),
      enabled: choose,
      retry: false,
    },
    queryClient,
  )
  const decision = useMutation(
    {
      mutationFn: async (action: 'prepare' | 'decline' | 'prepared') => {
        if (action !== 'prepare') {
          await reviewAction(teamId, item.documentId, { action, id: item.id })

          return
        }
        const { prepareAdjustment } = await import('./prepareAdjustment')
        const channel = await prepareAdjustment(
          teamId,
          user,
          bot,
          item,
          () => active.current,
          () => void queryClient.invalidateQueries({ queryKey: key(teamId, user) }),
        )

        if (active.current) onOpen(channel)
      },
      onError: (error) => toast.apiError(t('Something went wrong. Try again.'), error),
      onSettled: () => queryClient.invalidateQueries({ queryKey: key(teamId, user) }),
    },
    queryClient,
  )
  const options = (bots.data?.bots ?? []).map((row) => ({ value: row.id, label: row.name }))

  return (
    <article className="space-y-2 border-b border-line-control py-3 text-[13px] text-main">
      <p className="text-secondary">
        {t('External')} · {t('Request received')} ·{' '}
        {new Date(item.createdAt).toLocaleString(locale)}
      </p>
      <h3 className="font-medium wrap-anywhere">
        {item.title} · {t('Drive')} v{item.version}{' '}
        {item.current !== item.version && (
          <span className="text-secondary">
            {' '}
            · {t('Current version · v{n}', { n: item.current })}
          </span>
        )}
      </h3>
      <ReviewRecord record={item} />
      <blockquote
        dir="auto"
        className="border-s-2 border-line-control ps-2 whitespace-pre-wrap wrap-anywhere"
      >
        {item.unavailable ? t('Unavailable') : item.text}
      </blockquote>
      <div className="flex flex-wrap items-center gap-2">
        <Button
          size="xs"
          variant="secondary"
          disabled={decision.isPending}
          onClick={() => decision.mutate(item.accepted ? 'prepared' : 'decline')}
        >
          {item.accepted ? t('Mark as done') : t('Decline')}
        </Button>
        {!item.unavailable && (
          <Button
            size="xs"
            disabled={decision.isPending}
            aria-expanded={choose}
            onClick={() => show(!choose)}
          >
            {item.accepted ? t('Resume') : t('Prepare changes with a Bot')}
          </Button>
        )}
      </div>
      {choose && (
        <div className="space-y-2">
          <p>{t('Review the request in your private chat. Sending it may use your quota.')}</p>
          {bots.isError ? (
            <Button size="xs" variant="ghost" onClick={() => void bots.refetch()}>
              {t('Retry')}
            </Button>
          ) : bots.isLoading ? (
            <p>{t('Loading…')}</p>
          ) : !options.length ? (
            <p>{t('Open a private chat with another Bot first.')}</p>
          ) : (
            <>
              <AppSelect
                ariaLabel={t('Choose a Bot')}
                options={[{ value: '', label: t('Choose a Bot') }, ...options]}
                value={bot}
                onValueChange={setBot}
              />
              <Button
                size="xs"
                disabled={decision.isPending || !options.some((row) => row.value === bot)}
                onClick={() => decision.mutate('prepare')}
              >
                {t('Review in private chat')}
              </Button>
            </>
          )}
        </div>
      )}
    </article>
  )
}
