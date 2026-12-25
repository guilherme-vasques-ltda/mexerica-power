import { Button } from '../../components/ui/button'
import { t } from '../../i18n'

import type { CalendarViewMode } from './calendarPeriod'
import type { ReactNode } from 'react'

export function CalendarLoadNotice({
  query,
}: {
  query: { isPending: boolean; isFetching: boolean; refetch: () => Promise<unknown> }
}) {
  return query.isPending ? (
    <p role="status" aria-busy className="px-5 py-6 text-sm text-secondary">
      {t('Loading…')}
    </p>
  ) : (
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
  mode: CalendarViewMode
  showAll: () => void
}) {
  const ask = t('Create an automation here or ask a Bot in chat to schedule recurring work.')

  if (hiddenCount && (automations || mode === 'upcoming')) {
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
  if (mode === 'upcoming') return <EmptyCard title={t('No Bot automations in the next 7 days.')} />
  if (!automations) return <EmptyCard title={t('No automations yet')} text={ask} />

  return (
    <EmptyCard
      title={mode === 'day' ? t('No automations on this day') : t('No events')}
      text={ask}
    />
  )
}
