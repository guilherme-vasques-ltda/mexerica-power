import { useQuery } from '@tanstack/react-query'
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

import { calendarOccurrences, calendarQuery, dayFormat, statusLabels } from './calendarData'
import { CalendarPeriod } from './CalendarPeriodView'
import { calendarDays, shiftCalendarPeriod } from './calendarPeriod'

import type { CalendarOccurrence } from './calendarData'
import type { ScheduleViewMode } from '../../views/triggers/calendar/model'
import type { KeyboardEvent, ReactNode } from 'react'

const timeFormat = new Intl.DateTimeFormat(locale, {
  hour: '2-digit',
  minute: '2-digit',
  timeZoneName: 'shortOffset',
})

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

  function selectDay(next: Date) {
    setDay(next)
    setDetailKey(null)
  }

  function step(direction: -1 | 1) {
    selectDay(shiftCalendarPeriod(mode, day, direction))
  }

  function goToday() {
    const today = new Date()

    setClock(today)
    selectDay(today)
  }

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (detail || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return
    if ((event.target as HTMLElement).closest('input, textarea, select, [contenteditable]')) return
    if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
      event.preventDefault()
      step(event.key === 'ArrowLeft' ? -1 : 1)
    } else if (event.key.toLowerCase() === 't') goToday()
  }

  const emptyText = mode === 'day' ? t('No automations on this day') : t('No events')
  let notice: ReactNode

  if (query.isPending) {
    notice = (
      <p role="status" aria-busy className="px-5 py-6 text-sm text-secondary">
        {t('Loading…')}
      </p>
    )
  } else if (query.isError) {
    notice = (
      <div className="px-5 py-6">
        <Button
          variant="secondary"
          size="sm"
          disabled={query.isFetching}
          onClick={() => void query.refetch()}
        >
          {t('Retry')}
        </Button>
      </div>
    )
  }

  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col bg-surface-sheet" onKeyDown={onKeyDown}>
      <header className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 px-3 pb-2 pt-4 sm:px-5">
        <h1 className="flex items-center gap-2 text-lg font-semibold text-primary">
          <CalendarDays aria-hidden className="size-5 text-secondary" strokeWidth={1.75} />
          {t('Automation calendar')}
        </h1>
        <p className="flex min-w-0 items-center gap-1.5 break-words text-xs text-secondary">
          <Clock3 aria-hidden className="size-3.5 shrink-0" />
          <span>
            {t('Time zone')}: {zoneLabel(timeZone, day)}
          </span>
        </p>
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
        events={events}
        botName={(row) => target(row)?.title}
        notice={notice}
        empty={events.size ? undefined : emptyText}
        openDay={(next) => {
          selectDay(next)
          setMode('day')
        }}
        openOccurrence={setDetailKey}
        step={step}
        goToday={goToday}
      />

      <Modal
        open={Boolean(detail)}
        onClose={() => setDetailKey(null)}
        title={detail?.trigger.name ?? t('Details')}
      >
        {detail && (
          <OccurrenceDetails
            row={detail}
            teamId={teamId}
            timeZone={timeZone}
            target={target(detail)}
            onOpenConversation={onOpenConversation}
          />
        )}
      </Modal>
    </div>
  )
}

function OccurrenceDetails({
  row,
  teamId,
  timeZone,
  target,
  onOpenConversation,
}: {
  row: CalendarOccurrence
  teamId: string
  timeZone: string
  target?: { sessionId: string; title: string }
  onOpenConversation: (sessionId: string) => void
}) {
  return (
    <div className="space-y-3 px-4 pb-4 pt-3 text-sm text-secondary">
      <p>
        <time dateTime={row.start.toISOString()}>
          {dayFormat.format(row.start)} · {timeFormat.format(row.start)}
        </time>{' '}
        · {zoneLabel(timeZone, row.start)}
      </p>
      <p>
        {t('Status')}: {statusLabels[row.status]}
      </p>
      {row.trigger.triggerType === 'cron' && (
        <p>
          {t('Schedule time zone')}: {row.trigger.timeZone ?? 'UTC'}
        </p>
      )}
      {row.trigger.scheduleDescription && (
        <p className="break-words">{row.trigger.scheduleDescription}</p>
      )}
      {target && (
        <a
          className="inline-block max-w-full break-words rounded-sm text-primary underline focus-visible:ring-2 focus-visible:ring-line-focus"
          href={`/teams/${encodeURIComponent(teamId)}/agent/${encodeURIComponent(target.sessionId)}`}
          onClick={(event) => {
            event.preventDefault()
            showBotTrigger(target.sessionId, row.trigger.id)
            onOpenConversation(target.sessionId)
          }}
        >
          {t('Open')}: {target.title}
        </a>
      )}
    </div>
  )
}
