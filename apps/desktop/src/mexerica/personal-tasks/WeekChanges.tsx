// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Why the plan of the week grew or shrank: the count in words and, open, each movement.
import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { ChevronDown } from 'lucide-react'

import { locale, t } from '../../i18n'
import { queryClient } from '../../lib/query/client'
import { startOfWeek } from '../../views/triggers/calendar/model'

import { request, taskKeys, unreachable } from './client'
import { reasonLabel, weekSentence } from './weekText'
import './week-changes.css'

import type { Feature, Item, Snapshot, TaskScope, Week, WeekMovement } from './contract'

type Props = {
  scope: TaskScope
  load: { snapshot: Snapshot; features: ReadonlySet<Feature> }
  show: string
  zone: string
  today: string
  open: (item: Item) => void
}

export function WeekChanges({ scope, load, show, zone, today, open }: Props) {
  const { items, revision } = load.snapshot
  // In Today only, and never asked of a server that does not have it.
  const enabled = show === 'today' && load.features.has('weekPlan')
  // The same first day of the week as the Agenda.
  const weekStart = startOfWeek(new Date()).getDay()
  const week = useQuery(
    {
      queryKey: [...taskKeys.all(scope), 'week', zone, weekStart, today, revision],
      queryFn: async () => {
        const result = await request(scope, { kind: 'week', zone, weekStart })

        if (result.ok) return result.value as Week
        if (unreachable(result.status)) throw new Error('Week unavailable')

        // A server without the summary: nothing to show.
        return null
      },
      enabled,
      placeholderData: keepPreviousData,
      gcTime: 0,
      retry: false,
    },
    queryClient,
  )

  if (!enabled) return null
  if (week.isError)
    return (
      <p className="personal-task-week-failed" role="status">
        {t("Could not load this week's changes.")}
        <button type="button" onClick={() => void week.refetch()}>
          {t('Try again')}
        </button>
      </p>
    )
  const data = week.data

  if (!data || data.entries.length + data.exits.length === 0) return null

  return (
    <details className="personal-task-week">
      <summary>
        <h2>{t('This week|week')}</h2>
        <span>{weekSentence(data, zone)}</span>
        <ChevronDown size={18} aria-hidden />
      </summary>
      <Movements title={t('Came in|week')} rows={data.entries} {...{ items, zone, open }} />
      <Movements title={t('Left|week')} rows={data.exits} {...{ items, zone, open }} />
    </details>
  )
}

function Movements({
  title,
  rows,
  items,
  zone,
  open,
}: {
  title: string
  rows: WeekMovement[]
  items: readonly Item[]
  zone: string
  open: (item: Item) => void
}) {
  if (rows.length === 0) return null
  const day = new Intl.DateTimeFormat(locale, {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    timeZone: zone,
  })
  const byReason = Map.groupBy(rows, (row) => row.cause)

  return (
    <section aria-label={title}>
      <h3>{title}</h3>
      {[...byReason].map(([cause, movements]) => (
        <div key={cause}>
          <h4>
            {reasonLabel(cause)} <small>{movements.length}</small>
          </h4>
          <ul>
            {movements.map(({ taskId, at }, index) => {
              const item = items.find((entry) => entry.id === taskId)

              return (
                <li key={`${taskId}-${at}-${String(index)}`}>
                  <time dateTime={at}>{day.format(new Date(at))}</time>
                  {item ? (
                    <button type="button" onClick={() => open(item)}>
                      <bdi>{item.title}</bdi>
                    </button>
                  ) : (
                    <span>{t('Removed task')}</span>
                  )}
                </li>
              )
            })}
          </ul>
        </div>
      ))}
    </section>
  )
}
