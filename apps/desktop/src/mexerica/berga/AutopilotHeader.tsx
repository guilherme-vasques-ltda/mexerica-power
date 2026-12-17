// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { BookOpen, History, Pause, Search, SlidersHorizontal } from 'lucide-react'

import { Button } from '../../components/ui/button'
import { t } from '../../i18n'

export type AutopilotDrawer = 'none' | 'activity' | 'schedule' | 'rules'

export function AutopilotHeader({
  count,
  activitySupported,
  scheduleSupported,
  rulesSupported,
  drawer,
  checking,
  onToggleDrawer,
  onDiagnose,
}: {
  count: number
  activitySupported: boolean
  scheduleSupported: boolean
  rulesSupported: boolean
  drawer: AutopilotDrawer
  checking: boolean
  onToggleDrawer: (target: Exclude<AutopilotDrawer, 'none'>) => void
  onDiagnose: () => void
}) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h2 className="min-w-0 shrink-0 text-[13px] font-semibold text-primary">
        {t('Stalled tasks')}
        {count > 0 && (
          <span className="ml-1.5 font-medium tabular-nums text-secondary">{count}</span>
        )}
      </h2>
      <div className="flex flex-wrap items-center gap-1.5">
        {rulesSupported && (
          <Button
            size="xs"
            variant="secondary"
            aria-expanded={drawer === 'rules'}
            onClick={() => onToggleDrawer('rules')}
          >
            <BookOpen aria-hidden className="size-3.5" />
            {t('Rules')}
          </Button>
        )}
        {activitySupported && (
          <Button
            size="xs"
            variant="secondary"
            aria-expanded={drawer === 'activity'}
            onClick={() => onToggleDrawer('activity')}
          >
            <History aria-hidden className="size-3.5" />
            {t('Activity')}
          </Button>
        )}
        {scheduleSupported && (
          <Button
            size="xs"
            variant="secondary"
            aria-expanded={drawer === 'schedule'}
            onClick={() => onToggleDrawer('schedule')}
          >
            <SlidersHorizontal aria-hidden className="size-3.5" />
            {t('Schedule')}
          </Button>
        )}
        <Button size="xs" variant="secondary" disabled={checking} onClick={onDiagnose}>
          <Search aria-hidden className="size-3.5" />
          {checking ? t('Checking…') : t('Check now')}
        </Button>
      </div>
    </div>
  )
}

export function AutopilotSummaryBar({
  summaryLine,
  showQuickPause,
  pausing,
  onPause,
}: {
  summaryLine: string | null
  showQuickPause: boolean
  pausing: boolean
  onPause: () => void
}) {
  if (!summaryLine && !showQuickPause) return null

  return (
    <div className="flex items-center justify-between gap-2 text-xs text-secondary">
      <span className="min-w-0 flex-1">{summaryLine}</span>
      {showQuickPause && (
        <Button size="xs" variant="secondary" disabled={pausing} onClick={onPause}>
          <Pause aria-hidden className="size-3" />
          {t('Pause')}
        </Button>
      )}
    </div>
  )
}
