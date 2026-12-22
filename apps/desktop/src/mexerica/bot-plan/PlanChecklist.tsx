import { Popover } from '@base-ui/react/popover'
import clsx from 'clsx'
import { Circle, CircleCheck, CircleDashed, CircleMinus } from 'lucide-react'

import { t } from '../../i18n'

import { statusLabel, summaryLabel } from './labels'
import { planProgress } from './plan'

import type { PlanItem, PlanStatus } from './plan'
import type { ReactElement } from 'react'

const ICONS = {
  completed: { Icon: CircleCheck, className: 'text-status-success' },
  in_progress: { Icon: CircleDashed, className: 'text-action-primary' },
  pending: { Icon: Circle, className: 'text-tertiary' },
  dropped: { Icon: CircleMinus, className: 'text-tertiary' },
} satisfies Record<PlanStatus, unknown>

/** The whole checklist, opened from the button passed as `trigger`; Esc closes it and returns the focus there. */
export function PlanChecklist({
  items,
  trigger,
  onOpenChange,
}: {
  items: readonly PlanItem[]
  trigger: ReactElement
  onOpenChange?: (open: boolean) => void
}) {
  return (
    <Popover.Root onOpenChange={onOpenChange}>
      <Popover.Trigger render={trigger} />
      <Popover.Portal>
        <Popover.Positioner
          side="top"
          align="end"
          sideOffset={6}
          collisionPadding={12}
          className="z-floating"
        >
          <Popover.Popup
            aria-label={t('Checklist')}
            style={{ transformOrigin: 'var(--transform-origin)' }}
            className="t-dropdown is-open w-80 max-w-[calc(100vw-24px)] rounded-lg border border-line-control/60 bg-surface-raised p-3 shadow-[shadow:var(--surface-shadow)] outline-none"
          >
            <p className="text-[13px] font-medium text-primary">{t('Checklist')}</p>
            <p className="text-xs leading-5 text-secondary">{summaryLabel(planProgress(items))}</p>
            <ol className="mt-2 max-h-72 space-y-1.5 overflow-y-auto">
              {items.map(({ text, status }, index) => {
                const { Icon, className } = ICONS[status]

                return (
                  <li key={`${String(index)}:${text}`} className="flex items-start gap-2 text-xs">
                    <Icon aria-hidden className={clsx('mt-0.5 size-3.5 shrink-0', className)} />
                    <span
                      className={clsx(
                        'min-w-0 flex-1 [overflow-wrap:anywhere]',
                        status === 'completed' || status === 'dropped'
                          ? 'text-secondary'
                          : 'text-primary',
                        status === 'dropped' && 'line-through',
                        status === 'in_progress' && 'font-medium',
                      )}
                    >
                      {text}
                    </span>
                    <span className="shrink-0 text-[11px] text-tertiary">
                      {statusLabel(status)}
                    </span>
                  </li>
                )
              })}
            </ol>
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  )
}
