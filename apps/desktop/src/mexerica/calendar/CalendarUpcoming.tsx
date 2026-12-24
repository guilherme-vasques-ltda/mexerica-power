import { AgentAvatar } from '../../components/agent/AgentAvatar'
import { t } from '../../i18n'
import { dayKey } from '../../views/triggers/calendar/model'
import { clockLabel, useClockPresentation } from '../clock-format/preference'

import { dayFormat, eventName } from './calendarData'
import { groupUpcoming } from './upcoming'

import type { AgentConversation } from '../../api/agent-types'
import type { CalendarEvent } from './calendarData'
import type { ReactNode } from 'react'

export function CalendarUpcoming({
  days,
  now,
  events,
  bot,
  loopsOn,
  empty,
  openOccurrence,
}: {
  days: Date[]
  now: Date
  events: Map<string, CalendarEvent[]>
  bot: (row: CalendarEvent) => AgentConversation | undefined
  loopsOn: boolean
  empty?: ReactNode
  openOccurrence: (key: string) => void
}) {
  useClockPresentation()

  return (
    <div className="min-h-0 flex-1 overflow-y-auto px-3 py-4 sm:px-5">
      {loopsOn && (
        <p className="mb-3 text-xs text-secondary">{t('Loops show only their next check.')}</p>
      )}
      {empty ??
        days.map((day, index) => {
          const groups = groupUpcoming(events.get(dayKey(day)) ?? [], now)

          if (!groups.length) return null

          return (
            <section key={dayKey(day)} className="mb-4">
              <h2 className="mb-1 px-2 text-xs font-semibold text-secondary first-letter:uppercase">
                {index === 0 ? t('Today') : index === 1 ? t('Tomorrow') : dayFormat.format(day)}
              </h2>
              <ul>
                {groups.map(({ row, count }) => {
                  const owner = bot(row)

                  return (
                    <li key={row.key}>
                      <button
                        type="button"
                        className="flex w-full min-w-0 items-center gap-2.5 rounded-lg px-2 py-2 text-start outline-none hover:bg-state-hover focus-visible:ring-1 focus-visible:ring-line-focus"
                        onClick={() => openOccurrence(row.key)}
                      >
                        {owner && (
                          <span aria-hidden className="shrink-0">
                            <AgentAvatar
                              agentId={owner.sessionId}
                              avatar={owner.avatar}
                              avatarBackground={owner.avatarBackground}
                              size={32}
                              still
                              showBadge={false}
                            />
                          </span>
                        )}
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-sm font-medium text-main">
                            {eventName(row)}
                          </span>
                          <span className="block break-words text-xs text-secondary">
                            {owner?.title}
                            {count > 1 && <> · {t('Scheduled runs: {count}', { count })}</>}
                          </span>
                        </span>
                        <time
                          dateTime={row.start.toISOString()}
                          className="shrink-0 text-xs tabular-nums text-secondary"
                        >
                          {clockLabel(row.start)}
                        </time>
                      </button>
                    </li>
                  )
                })}
              </ul>
            </section>
          )
        })}
    </div>
  )
}
