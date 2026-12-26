import { useQuery } from '@tanstack/react-query'
import { Clock3, PanelLeftClose, PanelLeftOpen } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'

import { Modal } from '../../components/Modal'
import { useAgentSessions } from '../../components/sidebar/agentSessions'
import { IconButton } from '../../components/ui/icon-button'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'
import { addDays } from '../../views/triggers/calendar/model'
import { viewerTimeZone, zoneLabel } from '../../views/triggers/cronTime'
import { LoopsPanel } from '../loops/LoopsPanel'
import { loopsSupportedQuery } from '../loops/queries'
import { OneTimeChecksPanel } from '../one-time-checks/OneTimeChecksPanel'
import { checksSupportedQuery } from '../one-time-checks/queries'

import { AutomationTabs } from './AutomationTabs'
import {
  calendarQuery,
  eventName,
  eventSessionId,
  isGoogleEvent,
  isTaskEvent,
} from './calendarData'
import { calendarDetail } from './calendarDetail'
import { CalendarEmpty, CalendarLoadNotice } from './CalendarEmpty'
import { CalendarPeriod } from './CalendarPeriodView'
import { CalendarUpcoming } from './CalendarUpcoming'
import {
  readHiddenSources,
  readPanelHidden,
  writeHiddenSources,
  writePanelHidden,
} from './calendarSources'
import { EventDetails } from './EventDetails'
import { MiniMonth } from './MiniMonth'
import { NewInCalendar } from './NewInCalendar'
import { shownTab } from './shownTab'
import { SourceFilters } from './SourceFilters'
import { useCalendarEvents } from './useCalendarEvents'
import { useCalendarPeriodSelection } from './useCalendarPeriodSelection'

import type { AutomationTab } from './AutomationTabs'
import type { CalendarEvent } from './calendarData'
import type { PickedSlot } from './CalendarSlots'

export function AutomationCalendarView({
  teamId,
  userId,
  onOpenConversation,
}: {
  teamId: string
  userId: string
  onOpenConversation: (sessionId: string) => void
}) {
  const [hidden, setHidden] = useState(() => readHiddenSources(teamId))
  const [panelHidden, setPanelHidden] = useState(readPanelHidden)
  const [picked, setPicked] = useState<PickedSlot>()
  const query = useQuery(calendarQuery(teamId, userId))
  const [tab, setTab] = useState<AutomationTab>('calendar')
  const loopsOn = useQuery(loopsSupportedQuery(teamId, userId)).data === true
  const checksOn = useQuery(checksSupportedQuery(teamId, userId)).data === true
  const shown = shownTab(tab, { loopsOn, checksOn })
  const showCalendar = shown === 'calendar'
  const period = useCalendarPeriodSelection(showCalendar, query.dataUpdatedAt)
  const { upcoming, mode, now, day, days, opened, setOpened, selectDay } = period
  const { data: conversations } = useAgentSessions(teamId)
  const timeZone = viewerTimeZone()
  const sessions = useMemo(
    () =>
      new Map(
        conversations
          ?.filter((row) => !row.teamId || row.teamId === teamId)
          .map((row) => [row.sessionId, row]),
      ),
    [conversations, teamId],
  )
  const ownChats = [...sessions.values()].filter((row) => row.isOwner)
  const triggers = useMemo(() => query.data ?? [], [query.data])
  const {
    sources,
    events,
    hiddenCount,
    marked,
    layers,
    hiddenLayers,
    changeLayers,
    botFor,
    ...own
  } = useCalendarEvents({
    teamId,
    userId,
    loopsOn,
    triggers,
    sessions,
    days,
    day,
    mode,
    now,
    hidden,
  })
  const detail = query.isError ? undefined : calendarDetail(events, triggers, opened, now)

  if (opened && !detail) setOpened(undefined)
  const openOccurrence = (key: string) =>
    setOpened([...events.values()].flat().find((row) => row.key === key))

  useEffect(() => {
    if (query.error) toast.apiError(t('Could not load automations'), query.error)
  }, [query.error])

  const target = (row: CalendarEvent) => sessions.get(eventSessionId(row) ?? '')

  function changeHidden(next: Set<string>) {
    if (upcoming) {
      const offered = new Set(sources.map(({ key }) => key))

      for (const key of hidden) if (!offered.has(key)) next.add(key)
    }
    setHidden(next)
    writeHiddenSources(teamId, next)
  }

  const empty =
    query.isSuccess && !events.size ? (
      <CalendarEmpty
        automations={triggers.length}
        hiddenCount={hiddenCount}
        mode={mode}
        showAll={() => {
          changeHidden(new Set())
          changeLayers(
            upcoming
              ? new Set(
                  [...hiddenLayers].filter((layer) => layer !== 'automations' && layer !== 'loops'),
                )
              : new Set(),
          )
        }}
      />
    ) : undefined

  return (
    <div
      className="flex min-h-0 min-w-0 flex-1 gap-2 bg-surface-canvas"
      onKeyDown={detail ? undefined : period.onKeyDown}
    >
      {showCalendar && !panelHidden && (
        <aside
          id="automation-calendar-sidebar"
          aria-label={t('Calendar sidebar')}
          className="flex w-[min(18rem,38%)] shrink-0 flex-col gap-4 overflow-y-auto rounded-xl bg-surface-panel p-4"
        >
          {!upcoming && (
            <MiniMonth
              day={day}
              now={now}
              range={mode === 'week' ? [days[0], addDays(days[6], 1)] : undefined}
              marked={marked}
              onSelect={selectDay}
              onToday={period.goToday}
            />
          )}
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

      <div className="flex min-h-0 min-w-0 flex-1 flex-col rounded-xl bg-surface-sheet">
        <header className="flex min-w-0 flex-wrap items-center justify-between gap-3 border-b border-line-control px-5 py-3">
          <div className="flex min-w-0 items-center gap-2">
            {showCalendar && (
              <IconButton
                label={panelHidden ? t('Show calendar sidebar') : t('Hide calendar sidebar')}
                aria-expanded={!panelHidden}
                aria-controls="automation-calendar-sidebar"
                icon={panelHidden ? <PanelLeftOpen aria-hidden /> : <PanelLeftClose aria-hidden />}
                onClick={() => {
                  setPanelHidden(!panelHidden)
                  writePanelHidden(!panelHidden)
                }}
              />
            )}
            <div className="min-w-0">
              <h1 className="flex items-center gap-2 text-lg font-semibold text-primary">
                {t('Automation calendar')}
              </h1>
              <p className="flex min-w-0 items-center gap-1.5 break-words text-xs text-secondary">
                <Clock3 aria-hidden className="size-3.5 shrink-0" />
                <span>
                  {t('Time zone')}: {zoneLabel(timeZone, period.periodDay)}
                </span>
              </p>
            </div>
          </div>
          <AutomationTabs
            shown={shown}
            loopsOn={loopsOn}
            checksOn={checksOn}
            onChange={(next) => {
              if (next === 'calendar' && upcoming) period.changeMode('upcoming')
              setTab(next)
            }}
          />
          {showCalendar && !upcoming && (
            <NewInCalendar
              teamId={teamId}
              day={day}
              google={own.google}
              conversations={ownChats}
              picked={picked}
            />
          )}
        </header>

        {shown === 'checks' && (
          <OneTimeChecksPanel
            teamId={teamId}
            userId={userId}
            conversations={ownChats}
            onOpenConversation={onOpenConversation}
          />
        )}
        {shown === 'loops' && (
          <LoopsPanel
            teamId={teamId}
            userId={userId}
            botName={(sessionId) => sessions.get(sessionId)?.title}
            onOpenConversation={onOpenConversation}
          />
        )}
        {showCalendar && (
          <CalendarPeriod
            mode={mode}
            onMode={(next) => {
              period.changeMode(next)
              setPicked(undefined)
            }}
            {...{ day, days, now, events, selectDay, openOccurrence }}
            botName={(row) => {
              if (isGoogleEvent(row)) return row.google.calendarName

              return isTaskEvent(row) ? t('My tasks') : target(row)?.title
            }}
            notice={query.isSuccess ? undefined : <CalendarLoadNotice query={query} />}
            empty={empty}
            upcoming={
              upcoming && (
                <CalendarUpcoming
                  days={days}
                  now={now}
                  events={events}
                  source={botFor}
                  sessions={sessions}
                  loopsOn={loopsOn}
                  empty={empty}
                  openOccurrence={openOccurrence}
                />
              )
            }
            openDay={(next) => {
              selectDay(next)
              period.changeMode('day')
            }}
            pickSlot={setPicked}
            step={period.step}
            goToday={period.goToday}
          />
        )}
      </div>
      <Modal
        open={Boolean(detail)}
        onClose={() => setOpened(undefined)}
        title={detail ? eventName(detail) : t('Details')}
      >
        {detail && (
          <EventDetails
            row={detail}
            teamId={teamId}
            userId={userId}
            timeZone={timeZone}
            target={target(detail)}
            personalTasks={own.personalTasks}
            onOpenConversation={onOpenConversation}
            onDone={() => setOpened(undefined)}
          />
        )}
      </Modal>
    </div>
  )
}
