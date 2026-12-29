import { useQuery } from '@tanstack/react-query'
import { useEffect, useMemo, useState } from 'react'

import { Modal } from '../../components/Modal'
import { useAgentSessions } from '../../components/sidebar/agentSessions'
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
  isAutomationEvent,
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
import { CalendarSourcesBar, SourceIcon } from './CalendarSourcesBar'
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

  const tabs = (
    <AutomationTabs
      shown={shown}
      loopsOn={loopsOn}
      checksOn={checksOn}
      onChange={(next) => {
        if (next === 'calendar' && upcoming) period.changeMode('upcoming')
        setTab(next)
      }}
    />
  )

  return (
    <div
      className="@container flex min-h-0 min-w-0 flex-1 flex-col bg-surface-sheet"
      onKeyDown={detail ? undefined : period.onKeyDown}
    >
      {!showCalendar && (
        <header className="flex flex-wrap items-center gap-3 px-5 py-3">
          <h1 className="text-lg font-semibold text-primary">{t('Automation calendar')}</h1>
          {tabs}
        </header>
      )}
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
          sessions={ownChats.filter(
            (row) => !row.credentialSource && !row.group && row.kind !== 'channel',
          )}
          botName={(sessionId) => sessions.get(sessionId)?.title}
          onOpenConversation={onOpenConversation}
        />
      )}
      {showCalendar && (
        <CalendarPeriod
          tabs={tabs}
          zone={zoneLabel(timeZone, period.periodDay)}
          controls={
            <CalendarSourcesBar
              sources={sources}
              sessions={sessions}
              hidden={hidden}
              onChange={changeHidden}
              panelHidden={panelHidden}
              togglePanel={() => {
                setPanelHidden(!panelHidden)
                writePanelHidden(!panelHidden)
              }}
            />
          }
          create={
            !upcoming && (
              <NewInCalendar
                teamId={teamId}
                day={day}
                google={own.google}
                conversations={ownChats}
                picked={picked}
              />
            )
          }
          icon={(row) => {
            const source = botFor(row) ?? sources.find((item) => item.color === row.color)
            const session = sessions.get(source?.sessionId ?? '')

            return <SourceIcon size={16} source={source} session={session} />
          }}
          sidebar={
            !panelHidden && (
              <aside
                id="automation-calendar-sidebar"
                aria-label={t('Calendar sidebar')}
                className="flex w-[min(15rem,38%)] shrink-0 flex-col gap-4 overflow-y-auto border-e border-line-control px-3 py-2"
              >
                {!upcoming && (
                  <MiniMonth
                    day={day}
                    now={now}
                    range={mode === 'week' ? [days[0], addDays(days[6], 1)] : undefined}
                    marked={marked}
                    onSelect={selectDay}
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
            )
          }
          mode={mode}
          onMode={(next) => {
            period.changeMode(next)
            setPicked(undefined)
          }}
          {...{ day, days, now, events, selectDay, openOccurrence }}
          botName={(row) => {
            if (isGoogleEvent(row)) return row.google.calendarName
            if (isAutomationEvent(row)) return botFor(row)?.name || target(row)?.title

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
