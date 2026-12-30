import { useMutation, useQuery } from '@tanstack/react-query'
import { useRef, useState } from 'react'

import { api } from '../../api'
import { Button } from '../../components/ui/button'
import { t } from '../../i18n'
import { toast } from '../../components/ui/toast'
import { queryKeys } from '../../lib/query/keys'
import { viewerTimeZone } from '../../views/triggers/cronTime'
import { calendarQuery } from '../calendar/calendarData'
import { nextRunLine } from '../calendar/nextRunLine'
import { clockLabel } from '../clock-format/preference'

import { upcomingAgenda } from './agenda'

import type { RoutineAgendaChoice, RoutineAgendaOffer } from '../../api/agent-trigger-types'

const WEEKLY = '0 9 * * 1'

export type AgendaScope = {
  teamId: string
  userId: string
  channelId: string
  botId: string
  botName: string
}

export function AgendaSuggestion({
  teamId,
  channelId,
  botId,
  botName,
  userId,
  offerId,
  onChoice,
  onTrialDismiss,
}: AgendaScope & {
  offerId: string
  onChoice: (offer: RoutineAgendaOffer) => void
  onTrialDismiss?: () => void
}) {
  const [phase, setPhase] = useState<'offer' | 'confirm' | 'preview'>('offer')
  const [zone] = useState(viewerTimeZone)
  const choosing = useRef(false)
  const choice = useMutation({
    mutationFn: (input: RoutineAgendaChoice) =>
      api.chooseRoutineAgenda(teamId, channelId, botId, input),
    onSuccess: onChoice,
    onSettled: () => {
      choosing.current = false
    },
    onError: (error) =>
      toast.apiError(t('Could not update triggers. Try again.'), error, {
        fallback: t('Check your connection and try again.'),
      }),
  })
  const base = calendarQuery(teamId, userId)
  const read = useQuery({
    ...base,
    enabled: phase === 'preview',
    refetchInterval: false,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
    retry: false,
    gcTime: 0,
    queryKey: queryKeys.triggerList(teamId, 'agenda-try-once', userId, botId, offerId),
    select: (rows) => upcomingAgenda(rows, userId, teamId, new Date()),
  })
  const name = t('Weekly automation agenda')
  const instructions = t(
    'Summarize my automation agenda for the next seven days in this conversation. Read the schedule only.',
  )
  const choose = (input: RoutineAgendaChoice) => {
    if (choosing.current) return
    choosing.current = true
    choice.mutate(input)
  }
  const next = nextRunLine({ triggerType: 'cron', cronExpression: WEEKLY, timeZone: zone }, zone)

  return (
    <section
      aria-label={name}
      className="mx-4 mb-1.5 space-y-1.5 rounded-xl border border-line-control/60 bg-surface-raised px-3 py-2 text-start text-xs text-main"
    >
      <p className="font-medium">{name}</p>
      {phase === 'offer' && <p>{t('You asked for your automation agenda more than once.')}</p>}
      {phase === 'confirm' && (
        <p>
          {t(
            'The preview stays here with {bot}. It only reads your schedule and uses no Bot balance.',
            { bot: botName },
          )}
        </p>
      )}
      {phase !== 'preview' && next && <p className="text-secondary">{next}</p>}
      {phase === 'preview' && (
        <div aria-live="polite" className="space-y-1.5 text-secondary">
          {read.isFetching && <p>{t('Loading…')}</p>}
          {read.isError && (
            <p>
              {t('Could not load your automations.')}
              <Button size="xs" variant="ghost" onClick={() => void read.refetch()}>
                {t('Try again')}
              </Button>
            </p>
          )}
          {read.data && (
            <>
              <p>{t('Next 7 days')}</p>
              {!read.data.length ? (
                <p>{t('No Bot automations in the next 7 days.')}</p>
              ) : (
                <ul className="max-h-32 space-y-1 overflow-y-auto">
                  {read.data.map(({ id, name: title, start }) => (
                    <li key={id} className="flex flex-wrap items-baseline justify-between gap-x-2">
                      <span className="break-words">{title}</span>
                      <span>
                        {clockLabel(start, {
                          weekday: 'short',
                          hour: 'numeric',
                          minute: '2-digit',
                        })}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </>
          )}
        </div>
      )}
      <div className="flex flex-wrap gap-2">
        {phase === 'offer' && (
          <Button size="xs" onClick={() => setPhase('confirm')}>
            {t('Try once')}
          </Button>
        )}
        {phase === 'confirm' && (
          <Button size="xs" onClick={() => setPhase('preview')}>
            {t('Read schedule')}
          </Button>
        )}
        {phase === 'preview' && read.isSuccess && (
          <Button
            size="xs"
            disabled={choice.isPending}
            onClick={() =>
              choose({ action: 'draft', name, timeZone: zone, legacyInstructions: instructions })
            }
          >
            {t('Review schedule')}
          </Button>
        )}
        <Button
          size="xs"
          variant="ghost"
          disabled={choice.isPending}
          onClick={onTrialDismiss ?? (() => choose({ action: 'decline' }))}
        >
          {onTrialDismiss ? t('Dismiss') : t("Don't suggest in this conversation")}
        </Button>
      </div>
    </section>
  )
}
