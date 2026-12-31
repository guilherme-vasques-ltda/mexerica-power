// The events the grid shows: automations' runs, each running loop's next check (with Loops on), the
// person's reminders still to come and their personal tasks' due dates, each kind behind its own
// box in the filters, and each event behind its Bot's (or the "Personal" source's) box.
import { useQuery } from '@tanstack/react-query'
import { useCallback, useMemo, useState } from 'react'

import { t } from '../../i18n'
import { isBotRow, useAgentAvatarPicks } from '../../lib/agentAvatarChoices'
import { addDays, dayKey } from '../../views/triggers/calendar/model'
import { loopsQuery } from '../loops/queries'
import { ottoKey, useOtto } from '../otto/use-otto'

import {
  byStart,
  calendarOccurrences,
  isAutomationEvent,
  isGoogleEvent,
  isLoopEvent,
  isOttoEvent,
  isReminderEvent,
  isTaskEvent,
} from './calendarData'
import { googleFilterSources, googleOccurrences, googleSourceKey } from './calendarGoogle'
import { loopOccurrences, loopSourceId, loopSourceItems } from './calendarLoops'
import { OTTO_SOURCE, ottoOccurrences } from './calendarOtto'
import {
  blockOccurrences,
  PERSONAL_SOURCE,
  reminderOccurrences,
  reminderSourceId,
  reminderSourceItems,
  taskOccurrences,
} from './calendarPersonal'
import { calendarSources, readHiddenLayers, writeHiddenLayers } from './calendarSources'
import { personalItemsKey, personalTasksQuery, readReminders } from './personalClient'
import { isUpcomingEvent } from './upcoming'
import { calendarReadings, useGoogleCalendarLayer } from './useGoogleCalendar'

import type { AgentTrigger } from '../../api/agent-trigger-types'
import type { AgentConversation } from '../../api/agent-types'
import type { CalendarEvent } from './calendarData'
import type { CalendarViewMode } from './calendarPeriod'
import type { CalendarLayer } from './calendarSources'
import type { LayerOption } from './SourceFilters'

function layerOf(row: CalendarEvent): CalendarLayer {
  if (isAutomationEvent(row)) return 'automations'
  if (isLoopEvent(row)) return 'loops'
  if (isReminderEvent(row)) return 'reminders'
  if (isGoogleEvent(row)) return 'google'
  if (isOttoEvent(row)) return 'posts'

  return 'tasks'
}

/** The person's reminders and tasks, read only and kept under the team and the person. */
function usePersonalItems(teamId: string, userId: string) {
  const base = personalItemsKey(teamId, userId)
  const enabled = Boolean(teamId && userId)
  const reminders = useQuery({
    queryKey: [...base, 'reminders'],
    queryFn: () => readReminders(teamId),
    enabled,
    refetchInterval: 60_000,
    retry: false,
  }).data
  const tasks = useQuery({
    ...personalTasksQuery(teamId, userId),
    enabled,
    refetchInterval: 60_000,
  }).data

  return { reminders, tasks }
}

/** The posts scheduled in Otto, when the person connected an account; none otherwise. */
function useOttoPosts(teamId: string) {
  const otto = useOtto(teamId).data
  const connected = Boolean(otto?.available && otto.accounts.length > 0)
  const posts = useQuery({
    queryKey: [...ottoKey(teamId), 'scheduled'],
    queryFn: () => window.api.mexericaOttoScheduled(teamId),
    enabled: connected,
    refetchInterval: 5 * 60_000,
    retry: false,
  }).data

  return { connected, posts: useMemo(() => (connected ? (posts ?? []) : []), [connected, posts]) }
}

export function useCalendarEvents({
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
}: {
  teamId: string
  userId: string
  loopsOn: boolean
  triggers: AgentTrigger[]
  sessions: ReadonlyMap<string, AgentConversation>
  days: Date[]
  day: Date
  mode: CalendarViewMode
  now: Date
  hidden: ReadonlySet<string>
}) {
  const picks = useAgentAvatarPicks()
  const [hiddenLayers, setHiddenLayers] = useState(() => readHiddenLayers(teamId))
  const loopsData = useQuery({ ...loopsQuery(teamId, userId), enabled: loopsOn }).data
  const loops = useMemo(
    () => (loopsOn ? (loopsData?.loops ?? []).filter((loop) => loop.status === 'active') : []),
    [loopsOn, loopsData],
  )
  const personal = usePersonalItems(teamId, userId)
  const reminders = useMemo(() => personal.reminders ?? [], [personal.reminders])
  const tasks = useMemo(
    () =>
      (personal.tasks?.items ?? []).filter(
        (task) => task.due && !task.completedAt && !task.archivedAt,
      ),
    [personal.tasks],
  )
  const blocks = useMemo(
    () => (personal.tasks?.blocks ?? []).filter(({ status }) => status !== 'skipped'),
    [personal.tasks],
  )
  const google = useGoogleCalendarLayer(teamId, userId, days)
  const otto = useOttoPosts(teamId)
  const { sources, sourceOf, colorOf } = useMemo(() => {
    const own = calendarSources(
      [...triggers, ...loopSourceItems(loops), ...reminderSourceItems(reminders)],
      sessions,
      (row) => isBotRow(row, picks.get(row.sessionId)),
      tasks.length + blocks.length,
    )
    const calendars = googleFilterSources(google.events, google.sources)

    return { ...own, sources: [...own.sources, ...calendars] }
  }, [
    triggers,
    loops,
    reminders,
    tasks.length,
    blocks.length,
    sessions,
    picks,
    google.events,
    google.sources,
  ])
  const allIn = useCallback(
    (start: Date, end: Date): CalendarEvent[] =>
      [
        ...calendarOccurrences(triggers, start, end, now, colorOf),
        ...loopOccurrences(loops, start, end, (loop) => colorOf({ id: loopSourceId(loop) })),
        ...reminderOccurrences(reminders, start, end, (row) =>
          colorOf({ id: reminderSourceId(row) }),
        ),
        ...taskOccurrences(tasks, start, end, colorOf({ id: PERSONAL_SOURCE })),
        ...blockOccurrences(
          blocks,
          personal.tasks?.items ?? [],
          start,
          end,
          colorOf({ id: PERSONAL_SOURCE }),
        ),
        ...googleOccurrences(google.events, start, end),
        ...ottoOccurrences(otto.posts, start, end, colorOf({ id: OTTO_SOURCE })),
      ].sort(byStart),
    [
      triggers,
      loops,
      reminders,
      tasks,
      blocks,
      personal.tasks,
      google.events,
      otto.posts,
      now,
      colorOf,
    ],
  )
  const shown = useCallback(
    (row: CalendarEvent) => {
      if (hiddenLayers.has(layerOf(row))) return false
      if (isTaskEvent(row)) return !hidden.has(PERSONAL_SOURCE)
      if (isGoogleEvent(row)) return !hidden.has(googleSourceKey(row.google))
      if (isOttoEvent(row)) return true
      if (isAutomationEvent(row)) return !hidden.has(sourceOf(row.trigger))
      const id = isLoopEvent(row) ? loopSourceId(row.loop) : reminderSourceId(row.reminder)

      return !hidden.has(sourceOf({ id }))
    },
    [hidden, hiddenLayers, sourceOf],
  )
  const botSources = useMemo(
    () =>
      new Map(
        sources.filter((source) => source.kind === 'bot').map((source) => [source.key, source]),
      ),
    [sources],
  )
  const botFor = useCallback(
    (row: CalendarEvent) => {
      const id = isAutomationEvent(row)
        ? row.trigger.id
        : isLoopEvent(row)
          ? loopSourceId(row.loop)
          : null

      return id === null ? undefined : botSources.get(sourceOf({ id }))
    },
    [botSources, sourceOf],
  )
  const [events, hiddenCount] = useMemo(() => {
    const byDay = new Map<string, CalendarEvent[]>()
    let filteredOut = 0

    for (const date of days) {
      if (mode === 'month' && date.getMonth() !== day.getMonth()) continue
      const interval = allIn(date, addDays(date, 1))
      const all =
        mode === 'upcoming'
          ? interval.filter((row) => isUpcomingEvent(row, now) && Boolean(botFor(row)))
          : interval
      const rows = all.filter(shown)

      filteredOut += all.length - rows.length
      if (rows.length) byDay.set(dayKey(date), rows)
    }

    return [byDay, filteredOut] as const
  }, [days, day, mode, allIn, shown, now, botFor])
  const marked = useCallback(
    (start: Date, end: Date) =>
      new Set(
        allIn(start, end)
          .filter(shown)
          .map((row) => dayKey(row.start)),
      ),
    [allIn, shown],
  )
  const offered: (LayerOption | false)[] = [
    { layer: 'automations', title: t('Automations'), count: triggers.length },
    loopsOn && { layer: 'loops', title: t('Loops'), count: loops.length },
    Boolean(personal.reminders) && {
      layer: 'reminders',
      title: t('Reminders'),
      count: reminders.length,
    },
    Boolean(personal.tasks) && {
      layer: 'tasks',
      title: t('My tasks'),
      count: tasks.length + blocks.length,
    },
    google.available && { layer: 'google', title: t('Calendars'), count: google.events.length },
    otto.connected && { layer: 'posts', title: t('Scheduled posts'), count: otto.posts.length },
  ]
  const layers = offered.filter((option): option is LayerOption => Boolean(option))

  function changeLayers(next: Set<CalendarLayer>) {
    setHiddenLayers(next)
    writeHiddenLayers(teamId, next)
  }

  return {
    sources: mode === 'upcoming' ? [...botSources.values()] : sources,
    botFor,
    events,
    hiddenCount,
    marked,
    layers:
      mode === 'upcoming'
        ? layers.filter(({ layer }) => layer === 'automations' || layer === 'loops')
        : layers,
    hiddenLayers,
    changeLayers,
    google: google.state,
    ...calendarReadings(google, now, mode === 'upcoming' || hiddenLayers.has('google'), hidden),
    personalTasks: personal.tasks ?? undefined,
  }
}
