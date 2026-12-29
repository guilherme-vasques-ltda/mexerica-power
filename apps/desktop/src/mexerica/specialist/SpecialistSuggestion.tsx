import { useMutation, useQuery } from '@tanstack/react-query'
import { CornerUpLeft, MoveUpRight } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'

import { Button } from '../../components/ui/button'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'
import { queryClient } from '../../lib/query/client'
import { queryKeys } from '../../lib/query/keys'

import { BergaError } from '../berga/client'

import { specialistReason } from './copy'
import { answerSpecialist, specialistQuery } from './queries'
import { SpecialistReview } from './SpecialistReview'

import type {
  SpecialistAction,
  SpecialistChoice,
  SpecialistSuggestion as Suggestion,
} from './contract'

export function SpecialistSuggestion({
  teamId,
  userId,
  sessionId,
  revision,
  onOpen,
}: {
  teamId: string
  userId: string
  sessionId: string
  revision: string
  onOpen: (sessionId: string) => void
}) {
  const options = specialistQuery(teamId, userId, sessionId, revision)
  const query = useQuery(
    { ...options, enabled: typeof window.api?.mexericaBerga === 'function' },
    queryClient,
  )
  const current = useRef(true)
  const sending = useRef(false)
  const [review, setReview] = useState<{ action: SpecialistAction; item: Suggestion }>()
  const [sent, setSent] = useState(false)

  useEffect(() => {
    current.current = true

    return () => {
      current.current = false
    }
  }, [])

  const mutation = useMutation(
    {
      mutationFn: (choice: SpecialistChoice) => answerSpecialist(teamId, sessionId, choice),
      onSuccess: (destinationId, { action }) => {
        queryClient.setQueryData(options.queryKey, destinationId ? { destinationId } : {})
        if (destinationId) {
          void queryClient.invalidateQueries({ queryKey: queryKeys.agentSessions(teamId) })
          if (current.current) onOpen(destinationId)
        }
        if (current.current) {
          setReview(undefined)
          setSent(action === 'consult')
        }
      },
      onError: (error) =>
        toast.apiError(t('Could not complete the specialist request'), error, {
          fallback:
            error instanceof BergaError && error.code === 'specialist_suggestion_changed'
              ? t('This suggestion is no longer available.')
              : t('Check your connection and try again.'),
        }),
    },
    queryClient,
  )

  const { data } = query
  const suggestion = data?.suggestion
  const origin = data?.origin
  const destinationId = data?.destinationId

  function send(choice: SpecialistChoice) {
    if (sending.current) return
    sending.current = true
    mutation.mutate(choice, {
      onSettled: () => {
        sending.current = false
      },
    })
  }

  if (query.isError && !review)
    return (
      <Button size="xs" variant="ghost" onClick={() => void query.refetch()}>
        {t('Retry specialist check')}
      </Button>
    )
  if (origin)
    return (
      <Button
        size="xs"
        variant="secondary"
        className="h-auto min-h-6 max-w-full whitespace-normal [overflow-wrap:anywhere]"
        onClick={() => onOpen(origin.sessionId)}
      >
        <CornerUpLeft size={14} aria-hidden />
        {t('Back to {name}', { name: origin.name })}
      </Button>
    )
  if (destinationId)
    return (
      <Button size="xs" variant="secondary" onClick={() => onOpen(destinationId)}>
        {t('Open specialist conversation')}
      </Button>
    )

  return (
    <>
      {sent && (
        <p role="status" className="text-[13px] text-secondary">
          {t('The answer returns to this conversation.')}
        </p>
      )}
      {suggestion && (
        <section
          aria-label={t('Suggested specialist')}
          className="my-3 space-y-2 rounded-xl bg-surface-muted p-3"
        >
          <div className="flex items-start gap-2">
            <MoveUpRight size={16} aria-hidden className="mt-0.5 shrink-0 text-link" />
            <div className="min-w-0">
              <p className="break-words text-[13px] font-semibold text-primary">
                {t('{name} can help', { name: suggestion.name })}
              </p>
              <p className="text-[13px] text-secondary">{specialistReason(suggestion.reason)}</p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button
              size="xs"
              variant="ghost"
              disabled={mutation.isPending}
              onClick={() =>
                send({ id: suggestion.id, botId: suggestion.botId, action: 'dismiss' })
              }
            >
              {t('Continue here')}
            </Button>
            {suggestion.consultationAvailable && (
              <Button
                size="xs"
                variant="secondary"
                disabled={mutation.isPending}
                onClick={() => setReview({ action: 'consult', item: suggestion })}
              >
                {t('Consult and return')}
              </Button>
            )}
            <Button
              size="xs"
              className="h-auto min-h-6 max-w-full whitespace-normal [overflow-wrap:anywhere]"
              disabled={mutation.isPending}
              onClick={() => setReview({ action: 'continue', item: suggestion })}
            >
              {t('Continue with {name}', { name: suggestion.name })}
            </Button>
          </div>
        </section>
      )}
      {review && (
        <SpecialistReview
          action={review.action}
          item={review.item}
          busy={mutation.isPending}
          onClose={() => setReview(undefined)}
          onConfirm={(reviewed) =>
            send({
              action: review.action,
              id: review.item.id,
              botId: review.item.botId,
              reviewed,
            })
          }
        />
      )}
    </>
  )
}
