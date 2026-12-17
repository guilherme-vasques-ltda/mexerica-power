// The events the grid shows: automations' runs and, with Loops on, each running loop's next check,
// each kind behind its own box in the filters (MEP-994).
import { useQuery } from '@tanstack/react-query'
import { useCallback, useMemo, useState } from 'react'

import { t } from '../../i18n'
import { isBotRow, useAgentAvatarPicks } from '../../lib/agentAvatarChoices'
import { addDays, dayKey } from '../../views/triggers/calendar/model'
import { loopsQuery } from '../loops/queries'

import { byStart, calendarOccurrences, isLoopEvent } from './calendarData'
import { loopOccurrences, loopSourceId, loopSourceItems } from './calendarLoops'
import { calendarSources, readHiddenLayers, writeHiddenLayers } from './calendarSources'

import type { AgentTrigger } from '../../api/agent-trigger-types'
import type { AgentConversation } from '../../api/agent-types'
import type { ScheduleViewMode } from '../../views/triggers/calendar/model'
import type { CalendarEvent } from './calendarData'
import type { CalendarLayer } from './calendarSources'
import type { LayerOption } from './SourceFilters'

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
  mode: ScheduleViewMode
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
  const { sources, sourceOf, colorOf } = useMemo(
    () =>
      calendarSources([...triggers, ...loopSourceItems(loops)], sessions, (row) =>
        isBotRow(row, picks.get(row.sessionId)),
      ),
    [triggers, loops, sessions, picks],
  )
  const eventsIn = useCallback(
    (start: Date, end: Date): CalendarEvent[] =>
      [
        ...(hiddenLayers.has('automations')
          ? []
          : calendarOccurrences(triggers, start, end, now, colorOf)),
        ...(hiddenLayers.has('loops')
          ? []
          : loopOccurrences(loops, start, end, (loop) => colorOf({ id: loopSourceId(loop) }))),
      ].sort(byStart),
    [triggers, loops, hiddenLayers, now, colorOf],
  )
  const shown = useCallback(
    (row: CalendarEvent) =>
      !hidden.has(sourceOf(isLoopEvent(row) ? { id: loopSourceId(row.loop) } : row.trigger)),
    [hidden, sourceOf],
  )
  const [events, hiddenCount] = useMemo(() => {
    const byDay = new Map<string, CalendarEvent[]>()
    let filteredOut = 0

    for (const date of days) {
      if (mode === 'month' && date.getMonth() !== day.getMonth()) continue
      const next = addDays(date, 1)
      const all =
        calendarOccurrences(triggers, date, next, now).length +
        loopOccurrences(loops, date, next).length
      const rows = eventsIn(date, next).filter(shown)

      filteredOut += all - rows.length
      if (rows.length) byDay.set(dayKey(date), rows)
    }

    return [byDay, filteredOut] as const
  }, [days, day, mode, triggers, loops, now, eventsIn, shown])
  const marked = useCallback(
    (start: Date, end: Date) =>
      new Set(
        eventsIn(start, end)
          .filter(shown)
          .map((row) => dayKey(row.start)),
      ),
    [eventsIn, shown],
  )
  const layers: LayerOption[] = loopsOn
    ? [
        { layer: 'automations', title: t('Automations'), count: triggers.length },
        { layer: 'loops', title: t('Loops'), count: loops.length },
      ]
    : []

  function changeLayers(next: Set<CalendarLayer>) {
    setHiddenLayers(next)
    writeHiddenLayers(teamId, next)
  }

  return { sources, events, hiddenCount, marked, layers, hiddenLayers, changeLayers }
}
