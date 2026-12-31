import { t } from '../../i18n'
import { addDays } from '../../views/triggers/calendar/model'

import { MiniMonth } from './MiniMonth'
import { SourceFilters } from './SourceFilters'

import type { useCalendarPeriodSelection } from './useCalendarPeriodSelection'
import type { ComponentProps } from 'react'

export function CalendarSidebar({
  period: { upcoming, mode, days, day, now, selectDay },
  marked,
  filters,
}: {
  period: ReturnType<typeof useCalendarPeriodSelection>
  marked: ComponentProps<typeof MiniMonth>['marked']
  filters: ComponentProps<typeof SourceFilters>
}) {
  return (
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
      <SourceFilters {...filters} />
    </aside>
  )
}
