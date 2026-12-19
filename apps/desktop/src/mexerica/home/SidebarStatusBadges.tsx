import clsx from 'clsx'

import { Tooltip } from '../../components/ui/tooltip'
import { t } from '../../i18n'

import { formatStatusCount, hasStatusCounts } from './sidebarStatusCounts'
import { useSidebarStatusCounters } from './sidebarStatusPreference'

import type { SidebarStatusCounts } from './sidebarStatusCounts'

const PILL =
  'inline-flex h-4 min-w-4 shrink-0 items-center justify-center rounded-full px-1 text-[11px] font-medium leading-none tabular-nums text-inverse'

function waitingCountLabel(count: number): string {
  return count === 1 ? t('1 waiting for you') : t('{count} waiting for you', { count })
}

function failedCountLabel(count: number): string {
  return count === 1 ? t('1 failed') : t('{count} failed', { count })
}

function StatusPill({
  kind,
  count,
  label,
  tone,
}: {
  kind: 'waiting' | 'failed'
  count: number
  label: string
  tone: string
}) {
  return (
    <Tooltip content={label} triggerClassName="inline-flex shrink-0">
      <span data-sidebar-status={kind} className={clsx(PILL, tone)}>
        <span aria-hidden="true">{formatStatusCount(count)}</span>
        <span className="sr-only">{label}</span>
      </span>
    </Tooltip>
  )
}

/**
 * How many conversations wait on the person and how many failed, as two compact
 * pills. Nothing is drawn at zero or when the local Appearance switch is off.
 */
export function SidebarStatusBadges({
  counts,
  className,
}: {
  counts: SidebarStatusCounts
  className?: string
}) {
  const shown = useSidebarStatusCounters()

  if (!shown || !hasStatusCounts(counts)) return null

  return (
    <span
      data-sidebar-status-badges=""
      className={clsx('inline-flex shrink-0 items-center gap-1', className)}
    >
      {counts.waiting > 0 && (
        <StatusPill
          kind="waiting"
          count={counts.waiting}
          label={waitingCountLabel(counts.waiting)}
          tone="bg-status-attention"
        />
      )}
      {counts.failed > 0 && (
        <StatusPill
          kind="failed"
          count={counts.failed}
          label={failedCountLabel(counts.failed)}
          tone="bg-status-danger"
        />
      )}
    </span>
  )
}
