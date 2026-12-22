import { Button } from '../../components/ui/button'
import { t } from '../../i18n'

import type { ScheduleViewMode } from '../../views/triggers/calendar/model'
import type { ReactNode } from 'react'

/** The card over an empty grid: what is missing, and the way to fill it when there is one. */
function EmptyCard({ title, text, action }: { title: string; text?: string; action?: ReactNode }) {
  return (
    <div
      role="status"
      className="flex max-w-sm flex-col items-center gap-1.5 rounded-xl border border-line-control bg-surface-raised px-5 py-4 text-center shadow-sm"
    >
      <p className="text-sm font-medium text-primary">{title}</p>
      {text && <p className="text-xs text-secondary">{text}</p>}
      {action && <div className="pt-1">{action}</div>}
    </div>
  )
}

/**
 * Why the period shows nothing: no automation at all, the filters hiding this period's,
 * or none due here. Automations are made with New automation, an empty time, or a Bot in chat.
 */
export function CalendarEmpty({
  automations,
  hiddenCount,
  mode,
  showAll,
}: {
  automations: number
  hiddenCount: number
  mode: ScheduleViewMode
  showAll: () => void
}) {
  const ask = t('Create an automation here or ask a Bot in chat to schedule recurring work.')

  if (!automations) return <EmptyCard title={t('No automations yet')} text={ask} />
  if (hiddenCount) {
    return (
      <EmptyCard
        title={t('Filters hide {count} occurrences here', { count: hiddenCount })}
        action={
          <Button variant="secondary" size="sm" onClick={showAll}>
            {t('Show all')}
          </Button>
        }
      />
    )
  }

  return (
    <EmptyCard
      title={mode === 'day' ? t('No automations on this day') : t('No events')}
      text={ask}
    />
  )
}
