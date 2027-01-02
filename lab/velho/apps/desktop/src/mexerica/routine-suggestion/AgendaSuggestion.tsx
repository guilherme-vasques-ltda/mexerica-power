import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'

import { Button } from '../../components/ui/button'
import { t } from '../../i18n'
import { showBotTrigger } from '../../lib/botDetailsPanel'
import { queryKeys } from '../../lib/query/keys'
import { viewerTimeZone } from '../../views/triggers/cronTime'
import { calendarQuery } from '../calendar/calendarData'
import { NewAutomationDialog } from '../calendar/NewAutomationDialog'
import { nextRunLine } from '../calendar/nextRunLine'
import { clockLabel } from '../clock-format/preference'

import { agendaCreationKey, equivalentRoutine, upcomingAgenda } from './agenda'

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
  botId,
  botName,
  userId,
  offerId,
  onDismiss,
  onSaved,
}: AgendaScope & { offerId: string; onDismiss: () => void; onSaved: () => void }) {
  const [phase, setPhase] = useState<'offer' | 'confirm' | 'preview'>('offer')
  const [schedule, setSchedule] = useState(false)
  const [zone] = useState(viewerTimeZone)
  const client = useQueryClient()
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
          <Button size="xs" onClick={() => setSchedule(true)}>
            {t('Choose a schedule')}
          </Button>
        )}
        <Button size="xs" variant="ghost" onClick={onDismiss}>
          {t('Dismiss')}
        </Button>
      </div>
      {schedule && (
        <NewAutomationDialog
          teamId={teamId}
          expression={WEEKLY}
          conversations={[{ sessionId: botId, title: botName }]}
          suggested={{
            name,
            instructions: t(
              'Summarize my automation agenda for the next seven days in this conversation. Read the schedule only.',
            ),
            prepare: async (input) => {
              const rows = await client.fetchQuery({ ...base, staleTime: 0 })
              const existing = equivalentRoutine(rows, input, userId, teamId)
              const dedupeKey = await agendaCreationKey(input, userId, teamId)

              return { existing, dedupeKey }
            },
            onOpen: (id) => showBotTrigger(botId, id),
            onSaved,
          }}
          onClose={() => setSchedule(false)}
        />
      )}
    </section>
  )
}
