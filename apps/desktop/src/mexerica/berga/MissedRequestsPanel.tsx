import { queryOptions, useMutation, useQuery } from '@tanstack/react-query'
import { Forward } from 'lucide-react'
import { useLayoutEffect, useRef } from 'react'

import { Button } from '../../components/ui/button'
import { Switch } from '../../components/ui/Switch'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'
import { queryClient } from '../../lib/query/client'

import { BergaError, request } from './client'
import { isRaw } from './parse-raw'
import { bergaCapabilitiesQuery, bergaKeys } from './queries'

import type { OpenAdjustmentDraft } from './useStepAdjustment'
import type { MissedRequestChange, MissedRequestChoice } from './types'

type Omission = { id: string; conversationId: string; quote: string; missing: string }
type Review = { enabled: boolean; items: Omission[] }

function omission(value: unknown): Omission {
  if (
    !isRaw(value) ||
    typeof value.id !== 'string' ||
    typeof value.conversationId !== 'string' ||
    typeof value.quote !== 'string' ||
    typeof value.missing !== 'string'
  )
    throw new Error('Invalid review item')

  return {
    id: value.id,
    conversationId: value.conversationId,
    quote: value.quote,
    missing: value.missing,
  }
}

function review(value: unknown): Review {
  if (!isRaw(value) || typeof value.enabled !== 'boolean' || !Array.isArray(value.items))
    throw new Error('Invalid review')

  return { enabled: value.enabled, items: value.items.map(omission) }
}

const reviewQuery = (teamId: string, userId: string) =>
  queryOptions({
    queryKey: bergaKeys.missedRequests(teamId, userId),
    queryFn: async () => {
      try {
        return review(await request(teamId, { kind: 'missedRequests' }))
      } catch (error) {
        if (error instanceof BergaError && error.status === 404) return null
        throw error
      }
    },
    staleTime: 0,
    refetchInterval: 30_000,
    gcTime: 0,
  })

export function MissedRequestsPanel({
  teamId,
  userId,
  onOpen,
  onOpenDraft,
}: {
  teamId: string
  userId: string
  onOpen: (sessionId: string) => void
  onOpenDraft?: OpenAdjustmentDraft
}) {
  const capability = useQuery(bergaCapabilitiesQuery(teamId, userId), queryClient)
  const enabled = !capability.isError && capability.data?.missedRequests === true
  const options = reviewQuery(teamId, userId)
  const data = useQuery({ ...options, enabled }, queryClient)
  const current = useRef(false)

  useLayoutEffect(() => {
    current.current = true

    return () => {
      current.current = false
    }
  }, [])

  const update = useMutation(
    {
      mutationFn: (change: MissedRequestChange) =>
        request(teamId, { kind: 'changeMissedRequests', change }),
      onSuccess: (value, change) => {
        if (!current.current) return
        if (isRaw(value) && 'selected' in value && 'choice' in change) {
          const selected = omission(value.selected)

          if (selected.id !== change.id || selected.conversationId !== change.conversationId)
            throw new Error('Wrong conversation')
          if (change.choice === 'open') onOpen(selected.conversationId)
          if (change.choice === 'resume')
            onOpenDraft?.(
              selected.conversationId,
              teamId,
              t('Please cover {part} from my previous request.', { part: selected.missing }),
            )

          return
        }

        queryClient.setQueryData(options.queryKey, review(value))
      },
      onError: (error) => {
        if (!current.current) return
        toast.apiError(t('Could not update the review'), error, {
          fallback: t('Check your connection and try again.'),
        })
        void data.refetch()
      },
    },
    queryClient,
  )

  if (!enabled || data.data === null || data.isPending) return null
  const shown = data.isError ? undefined : data.data
  const act = (item: Omission, choice: MissedRequestChoice) =>
    update.mutate({ id: item.id, conversationId: item.conversationId, choice })

  return (
    <section
      aria-label={t('Review earlier requests')}
      className="flex flex-col gap-2 text-[12.5px] text-secondary"
    >
      <div className="flex items-center gap-2">
        <h2 className="min-w-0 flex-1 text-[13px] font-semibold text-primary">
          {t('Review earlier requests')}
        </h2>
        {shown && (
          <Switch
            label={t('Review earlier requests')}
            checked={shown.enabled}
            disabled={update.isPending}
            onChange={(enabled) => update.mutate({ enabled })}
          />
        )}
      </div>
      {data.isError ? (
        <div className="flex flex-wrap items-center gap-2">
          <span>{t('Could not load the review.')}</span>
          <Button variant="ghost" size="xs" onClick={() => void data.refetch()}>
            {t('Retry')}
          </Button>
        </div>
      ) : (
        <p>{t('Check recent private conversations for parts that may still need an answer.')}</p>
      )}
      {shown?.enabled && shown.items.length === 0 && <p>{t('Nothing to review.')}</p>}
      {shown?.enabled && shown.items.length > 0 && (
        <ul className="flex flex-col gap-3">
          {shown.items.map((item) => (
            <li key={item.id} className="space-y-1.5">
              <p className="flex items-start gap-1.5 font-medium text-primary">
                <Forward aria-hidden className="mt-0.5 size-3.5 shrink-0 text-status-attention" />
                <span dir="auto">{t('May still be missing: {part}', { part: item.missing })}</span>
              </p>
              <blockquote dir="auto" className="border-s border-line-control ps-3">
                {item.quote}
              </blockquote>
              <div className="flex flex-wrap gap-1">
                <Button
                  size="xs"
                  variant="secondary"
                  disabled={update.isPending}
                  onClick={() => act(item, 'open')}
                >
                  {t('Open conversation')}
                </Button>
                {onOpenDraft && (
                  <Button
                    size="xs"
                    variant="ghost"
                    disabled={update.isPending}
                    onClick={() => act(item, 'resume')}
                  >
                    {t('Resume')}
                  </Button>
                )}
                <Button
                  size="xs"
                  variant="ghost"
                  disabled={update.isPending}
                  onClick={() => act(item, 'resolved')}
                >
                  {t('Already resolved')}
                </Button>
                <Button
                  size="xs"
                  variant="ghost"
                  disabled={update.isPending}
                  onClick={() => act(item, 'dismissed')}
                >
                  {t('Dismiss')}
                </Button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
