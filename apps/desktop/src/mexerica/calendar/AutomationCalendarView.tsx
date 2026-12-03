import { useQuery } from '@tanstack/react-query'
import clsx from 'clsx'
import { CalendarDays, Clock3 } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'

import { Modal } from '../../components/Modal'
import { useAgentSessions } from '../../components/sidebar/agentSessions'
import { Button } from '../../components/ui/button'
import { toast } from '../../components/ui/toast'
import { locale, t } from '../../i18n'
import { showBotTrigger } from '../../lib/botDetailsPanel'
import { addDays, dayKey } from '../../views/triggers/calendar/model'
import { viewerTimeZone, zoneLabel } from '../../views/triggers/cronTime'

import { calendarOccurrences, calendarQuery, dayFormat } from './calendarData'
import { CalendarPeriod } from './CalendarPeriod'
import { calendarDays, shiftCalendarPeriod } from './calendarPeriod'

import type { CalendarOccurrence } from './calendarData'
import type { ScheduleViewMode } from '../../views/triggers/calendar/model'

const timeFormat = new Intl.DateTimeFormat(locale, {
  hour: '2-digit',
  minute: '2-digit',
  timeZoneName: 'shortOffset',
})

const statuses = {
  scheduled: { label: t('Scheduled'), style: 'bg-state-hover text-primary' },
  paused: { label: t('Paused'), style: 'border border-dashed border-line-control text-secondary' },
  started: { label: t('Started'), style: 'bg-status-success/10 text-status-success' },
  missed: { label: t('Missed run'), style: 'bg-status-warning/10 text-status-warning' },
  webhook: { label: t('Webhook'), style: 'bg-state-hover text-primary' },
}

export function AutomationCalendarView({
  teamId,
  userId,
  onOpenConversation,
}: {
  teamId: string
  userId: string
  onOpenConversation: (sessionId: string) => void
}) {
  const [clock, setClock] = useState(() => new Date())
  const [day, setDay] = useState(clock)
  const [mode, setMode] = useState<ScheduleViewMode>('week')
  const [detailKey, setDetailKey] = useState<string | null>(null)
  const query = useQuery(calendarQuery(teamId, userId))
  const now = useMemo(
    () => new Date(Math.max(clock.getTime(), query.dataUpdatedAt)),
    [clock, query.dataUpdatedAt],
  )
  const { data: conversations } = useAgentSessions(teamId)
  const timeZone = viewerTimeZone()
  const days = useMemo(() => calendarDays(mode, day), [mode, day])
  const events = useMemo(() => {
    const byDay = new Map<string, CalendarOccurrence[]>()

    for (const date of days) {
      if (mode === 'month' && date.getMonth() !== day.getMonth()) continue
      const rows = calendarOccurrences(query.data ?? [], date, addDays(date, 1), now)

      if (rows.length) byDay.set(dayKey(date), rows)
    }

    return byDay
  }, [days, day, mode, query.data, now])
  const detail =
    query.isError || !detailKey
      ? undefined
      : [...events.values()].flat().find((row) => row.key === detailKey)
  const sessions = useMemo(
    () =>
      new Map(
        conversations
          ?.filter((row) => !row.teamId || row.teamId === teamId)
          .map((row) => [row.sessionId, row]),
      ),
    [conversations, teamId],
  )

  useEffect(() => {
    if (query.error) toast.apiError(t('Could not load automations'), query.error)
  }, [query.error])

  const target = (row: CalendarOccurrence) => sessions.get(row.trigger.targetSessionId ?? '')
  const detailTarget = detail && target(detail)

  function selectDay(next: Date) {
    setDay(next)
    setDetailKey(null)
  }

  return (
    <div className="min-h-0 min-w-0 flex-1 overflow-y-auto bg-surface-sheet">
      <div className="mx-auto flex w-full max-w-4xl min-w-0 flex-col gap-5 px-3 py-5 sm:px-6 sm:py-7">
        <header className="flex min-w-0 items-start gap-3">
          <span className="flex size-10 shrink-0 items-center justify-center rounded-xl border border-line-control bg-surface-raised text-secondary">
            <CalendarDays aria-hidden className="size-5" strokeWidth={1.75} />
          </span>
          <div className="min-w-0">
            <h1 className="text-xl font-semibold text-primary">{t('Automation calendar')}</h1>
            <p className="mt-1 flex items-center gap-1.5 break-words text-xs text-secondary">
              <Clock3 aria-hidden className="size-3.5 shrink-0" />
              <span>
                {t('Time zone')}: {zoneLabel(timeZone, day)}
              </span>
            </p>
          </div>
        </header>

        <CalendarPeriod
          mode={mode}
          onMode={(next) => {
            setMode(next)
            setDetailKey(null)
          }}
          day={day}
          days={days}
          now={now}
          events={query.isError ? undefined : events}
          openDay={(next) => {
            selectDay(next)
            setMode('day')
          }}
          openOccurrence={setDetailKey}
          step={(direction) => selectDay(shiftCalendarPeriod(mode, day, direction))}
          goToday={() => {
            const today = new Date()

            setClock(today)
            selectDay(today)
          }}
        />

        <section
          aria-label={t('Schedule')}
          aria-busy={query.isPending}
          className="@container min-w-0"
        >
          {query.isPending ? (
            <p
              role="status"
              className="rounded-xl border border-line-control p-4 text-sm text-secondary"
            >
              {t('Loading…')}
            </p>
          ) : query.isError ? (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-line-control p-3">
              <Button
                variant="secondary"
                size="sm"
                disabled={query.isFetching}
                onClick={() => void query.refetch()}
              >
                {t('Retry')}
              </Button>
            </div>
          ) : events.size === 0 ? (
            <p
              role="status"
              className="rounded-xl border border-dashed border-line-control p-5 text-sm text-secondary"
            >
              {mode === 'day' ? t('No automations on this day') : t('No events')}
            </p>
          ) : (
            mode !== 'month' && (
              <div className="space-y-4">
                {days.map((date) => {
                  const rows = events.get(dayKey(date))

                  return (
                    rows && (
                      <div key={dayKey(date)}>
                        {mode === 'week' && (
                          <h3 className="mb-2 text-sm font-semibold text-primary first-letter:uppercase">
                            {dayFormat.format(date)}
                          </h3>
                        )}
                        <OccurrenceList
                          rows={rows}
                          targetTitle={(row) => target(row)?.title}
                          openOccurrence={setDetailKey}
                        />
                      </div>
                    )
                  )
                })}
              </div>
            )
          )}
        </section>
      </div>

      <Modal
        open={Boolean(detail)}
        onClose={() => setDetailKey(null)}
        title={detail?.trigger.name ?? t('Details')}
      >
        {detail && (
          <div className="space-y-3 px-4 pb-4 pt-3 text-sm text-secondary">
            <p>
              <time dateTime={detail.start.toISOString()}>
                {dayFormat.format(detail.start)} · {timeFormat.format(detail.start)}
              </time>{' '}
              · {zoneLabel(timeZone, detail.start)}
            </p>
            <p>
              {t('Status')}: {statuses[detail.status].label}
            </p>
            {detail.trigger.triggerType === 'cron' && (
              <p>
                {t('Schedule time zone')}: {detail.trigger.timeZone ?? 'UTC'}
              </p>
            )}
            {detail.trigger.scheduleDescription && (
              <p className="break-words">{detail.trigger.scheduleDescription}</p>
            )}
            {detailTarget && (
              <a
                className="inline-block max-w-full break-words rounded-sm text-primary underline focus-visible:ring-2 focus-visible:ring-line-focus"
                href={`/teams/${encodeURIComponent(teamId)}/agent/${encodeURIComponent(detailTarget.sessionId)}`}
                onClick={(event) => {
                  event.preventDefault()
                  showBotTrigger(detailTarget.sessionId, detail.trigger.id)
                  onOpenConversation(detailTarget.sessionId)
                }}
              >
                {t('Open')}: {detailTarget.title}
              </a>
            )}
          </div>
        )}
      </Modal>
    </div>
  )
}

function OccurrenceList({
  rows,
  targetTitle,
  openOccurrence,
}: {
  rows: CalendarOccurrence[]
  targetTitle: (row: CalendarOccurrence) => string | undefined
  openOccurrence: (key: string) => void
}) {
  return (
    <ul className="divide-y divide-line-control rounded-xl border border-line-control bg-surface-raised">
      {rows.map((row) => {
        const status = statuses[row.status]

        return (
          <li
            key={row.key}
            className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1.5 p-3 @sm:grid-cols-[7rem_minmax(0,1fr)_auto_auto]"
          >
            <time
              dateTime={row.start.toISOString()}
              className="text-xs tabular-nums text-secondary"
            >
              {timeFormat.format(row.start)}
            </time>
            <div className="col-start-1 row-start-2 min-w-0 break-words @sm:col-start-2 @sm:row-start-1">
              <p className="text-sm font-semibold text-primary">{row.trigger.name}</p>
              <p className="text-xs text-secondary">
                {targetTitle(row) ?? t('Unknown destination')}
              </p>
            </div>
            <span
              className={clsx(
                'col-start-2 row-start-1 justify-self-end rounded-md px-2 py-1 text-xs @sm:col-start-3',
                status.style,
              )}
            >
              {status.label}
            </span>
            <Button
              variant="ghost"
              size="sm"
              className="col-start-2 row-start-2 @sm:col-start-4 @sm:row-start-1"
              aria-label={`${t('Details')}: ${row.trigger.name}, ${timeFormat.format(row.start)}`}
              onClick={() => openOccurrence(row.key)}
            >
              {t('Details')}
            </Button>
          </li>
        )
      })}
    </ul>
  )
}
