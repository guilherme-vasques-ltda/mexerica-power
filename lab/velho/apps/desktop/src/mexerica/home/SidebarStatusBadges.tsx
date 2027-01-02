import clsx from 'clsx'
import { CircleAlert } from 'lucide-react'

import { CountBadge } from '../../components/ui/count-badge'
import { Tooltip } from '../../components/ui/tooltip'
import { t } from '../../i18n'

import { formatStatusCount } from './sidebarStatusCounts'
import { useSidebarStatusCounters } from './sidebarStatusPreference'

import type { SidebarStatusCounts } from './sidebarStatusCounts'

function waitingCountLabel(count: number): string {
  return count === 1 ? t('1 waiting for you') : t('{count} waiting for you', { count })
}

function failedCountLabel(count: number): string {
  return count === 1 ? t('1 failed') : t('{count} failed', { count })
}

function WaitingBadge({ count, label }: { count: number; label: string }) {
  return (
    <Tooltip content={label} triggerClassName="inline-flex shrink-0">
      <span data-sidebar-status="waiting" className="inline-flex shrink-0">
        <CountBadge count={count} max={9} size="md" tone="unread" label={label} />
      </span>
    </Tooltip>
  )
}

function FailedCounter({ count, label }: { count: number; label: string }) {
  return (
    <Tooltip content={label} triggerClassName="inline-flex shrink-0">
      <span
        data-sidebar-status="failed"
        className="inline-flex shrink-0 items-center gap-0.5 text-status-danger"
      >
        <CircleAlert aria-hidden="true" className="size-3.5 shrink-0" strokeWidth={2} />
        <span aria-hidden="true" className="text-[11px] font-medium leading-none tabular-nums">
          {formatStatusCount(count)}
        </span>
        <span className="sr-only">{label}</span>
      </span>
    </Tooltip>
  )
}

function FailedRowMark({ label }: { label: string }) {
  return (
    <Tooltip content={label} triggerClassName="inline-flex shrink-0">
      <span
        data-sidebar-status="failed"
        className="inline-flex shrink-0 items-center text-status-danger"
      >
        <CircleAlert aria-hidden="true" className="size-3.5 shrink-0" strokeWidth={2} />
        <span className="sr-only">{label}</span>
      </span>
    </Tooltip>
  )
}

/**
 * How many conversations wait on the person and how many failed. Summary
 * counters are drawn for groups and sub-task headings; rows keep a single
 * failed alert and only show waiting from two up, leaving one to the orange dot.
 * Nothing is drawn at zero or when the local Appearance switch is off.
 */
export function SidebarStatusBadges({
  counts,
  variant = 'summary',
  className,
}: {
  counts: SidebarStatusCounts
  variant?: 'summary' | 'row'
  className?: string
}) {
  const shown = useSidebarStatusCounters()
  const showWaiting = variant === 'row' ? counts.waiting > 1 : counts.waiting > 0
  const showFailed = counts.failed > 0

  if (!shown || (!showWaiting && !showFailed)) return null

  return (
    <span
      data-sidebar-status-badges=""
      className={clsx('inline-flex shrink-0 items-center gap-1', className)}
    >
      {showWaiting && (
        <WaitingBadge count={counts.waiting} label={waitingCountLabel(counts.waiting)} />
      )}
      {showFailed &&
        (variant === 'row' ? (
          <FailedRowMark label={t('Failed')} />
        ) : (
          <FailedCounter count={counts.failed} label={failedCountLabel(counts.failed)} />
        ))}
    </span>
  )
}
