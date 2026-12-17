import { useQuery } from '@tanstack/react-query'
import { CalendarDays, Clock3, PanelLeftClose, PanelLeftOpen, Repeat } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'

import { Modal } from '../../components/Modal'
import { useAgentSessions } from '../../components/sidebar/agentSessions'
import { Button } from '../../components/ui/button'
import { IconButton } from '../../components/ui/icon-button'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'
import { addDays } from '../../views/triggers/calendar/model'
import { viewerTimeZone, zoneLabel } from '../../views/triggers/cronTime'
import { LoopsPanel } from '../loops/LoopsPanel'
import { loopsSupportedQuery } from '../loops/queries'

import { calendarQuery, eventName, eventSessionId, isLoopEvent } from './calendarData'
import { CalendarEmpty } from './CalendarEmpty'
import { calendarDays, shiftCalendarPeriod } from './calendarPeriod'
import { CalendarPeriod } from './CalendarPeriodView'
import {
  readHiddenSources,
  readPanelHidden,
  writeHiddenSources,
  writePanelHidden,
} from './calendarSources'
import { LoopCheckDetails } from './LoopCheckDetails'
import { MiniMonth } from './MiniMonth'
import { OccurrenceDetails } from './OccurrenceDetails'
import { SourceFilters } from './SourceFilters'
import { useCalendarEvents } from './useCalendarEvents'

import type { ScheduleViewMode } from '../../views/triggers/calendar/model'
import type { CalendarEvent } from './calendarData'
import type { KeyboardEvent, ReactNode } from 'react'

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
  const [hidden, setHidden] = useState(() => readHiddenSources(teamId))
  const [panelHidden, setPanelHidden] = useState(readPanelHidden)
  const query = useQuery(calendarQuery(teamId, userId))
  const [tab, setTab] = useState<'calendar' | 'loops'>('calendar')
  const loopsOn = useQuery(loopsSupportedQuery(teamId, userId)).data === true
  const showLoops = loopsOn && tab === 'loops'
  const now = useMemo(
    () => new Date(Math.max(clock.getTime(), query.dataUpdatedAt)),
    [clock, query.dataUpdatedAt],
  )
  const { data: conversations } = useAgentSessions(teamId)
  const timeZone = viewerTimeZone()
  const days = useMemo(() => calendarDays(mode, day), [mode, day])
  const sessions = useMemo(
    () =>
      new Map(
        conversations
          ?.filter((row) => !row.teamId || row.teamId === teamId)
          .map((row) => [row.sessionId, row]),
      ),
    [conversations, teamId],
  )
  const triggers = useMemo(() => query.data ?? [], [query.data])
  const { sources, events, hiddenCount, marked, layers, hiddenLayers, changeLayers } =
    useCalendarEvents({ teamId, userId, loopsOn, triggers, sessions, days, day, mode, now, hidden })
  const detail =
    query.isError || !detailKey
      ? undefined
      : [...events.values()].flat().find((row) => row.key === detailKey)

  useEffect(() => {
    if (query.error) toast.apiError(t('Could not load automations'), query.error)
  }, [query.error])

  const target = (row: CalendarEvent) => sessions.get(eventSessionId(row) ?? '')

  function selectDay(next: Date) {
    setDay(next)
    setDetailKey(null)
  }

  function changeHidden(next: Set<string>) {
    setHidden(next)
    writeHiddenSources(teamId, next)
  }

  function togglePanel() {
    setPanelHidden(!panelHidden)
    writePanelHidden(!panelHidden)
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
    if (showLoops || detail || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey)
      return
    if ((event.target as HTMLElement).closest('input, textarea, select, [contenteditable]')) return
    if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
      event.preventDefault()
      step(event.key === 'ArrowLeft' ? -1 : 1)
    } else if (event.key.toLowerCase() === 't') goToday()
  }

  const empty =
    query.isSuccess && !events.size ? (
      <CalendarEmpty
        automations={triggers.length}
        hiddenCount={hiddenCount}
        mode={mode}
        showAll={() => {
          changeHidden(new Set())
          changeLayers(new Set())
        }}
      />
    ) : undefined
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
        {!showLoops && (
          <IconButton
            label={panelHidden ? t('Show calendar sidebar') : t('Hide calendar sidebar')}
            aria-expanded={!panelHidden}
            aria-controls="automation-calendar-sidebar"
            icon={panelHidden ? <PanelLeftOpen aria-hidden /> : <PanelLeftClose aria-hidden />}
            onClick={togglePanel}
          />
        )}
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
        {loopsOn && (
          <div role="tablist" aria-label={t('Automations')} className="ml-auto flex gap-1">
            <Button
              role="tab"
              aria-selected={!showLoops}
              variant={showLoops ? 'ghost' : 'secondary'}
              size="xs"
              onClick={() => setTab('calendar')}
            >
              <CalendarDays aria-hidden className="size-3.5" />
              {t('Calendar')}
            </Button>
            <Button
              role="tab"
              aria-selected={showLoops}
              variant={showLoops ? 'secondary' : 'ghost'}
              size="xs"
              onClick={() => setTab('loops')}
            >
              <Repeat aria-hidden className="size-3.5" />
              {t('Loops')}
            </Button>
          </div>
        )}
      </header>

      {showLoops ? (
        <LoopsPanel
          teamId={teamId}
          userId={userId}
          botName={(sessionId) => sessions.get(sessionId)?.title}
          onOpenConversation={onOpenConversation}
        />
      ) : (
        <div className="flex min-h-0 min-w-0 flex-1">
          {!panelHidden && (
            <aside
              id="automation-calendar-sidebar"
              aria-label={t('Calendar sidebar')}
              className="flex w-60 shrink-0 flex-col gap-4 overflow-y-auto border-r border-t border-line-control px-3 py-3"
            >
              <MiniMonth
                day={day}
                now={now}
                range={mode === 'week' ? [days[0], addDays(days[6], 1)] : undefined}
                marked={marked}
                onSelect={selectDay}
                onToday={goToday}
              />
              <SourceFilters
                sources={sources}
                hidden={hidden}
                onChange={changeHidden}
                layers={layers}
                hiddenLayers={hiddenLayers}
                onLayers={changeLayers}
              />
            </aside>
          )}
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
            empty={empty}
            openDay={(next) => {
              selectDay(next)
              setMode('day')
            }}
            openOccurrence={setDetailKey}
            step={step}
            goToday={goToday}
          />
        </div>
      )}

      <Modal
        open={Boolean(detail)}
        onClose={() => setDetailKey(null)}
        title={detail ? eventName(detail) : t('Details')}
      >
        {detail && isLoopEvent(detail) && (
          <LoopCheckDetails
            row={detail}
            teamId={teamId}
            userId={userId}
            timeZone={timeZone}
            bot={target(detail)?.title}
            onOpenConversation={onOpenConversation}
            onDone={() => setDetailKey(null)}
          />
        )}
        {detail && !isLoopEvent(detail) && (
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
