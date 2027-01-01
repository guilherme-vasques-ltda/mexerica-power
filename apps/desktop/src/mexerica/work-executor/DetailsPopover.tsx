import { Popover } from '@base-ui/react/popover'
import { Info, TriangleAlert } from 'lucide-react'

import { t } from '../../i18n'

import { ExecutionDetails } from './ExecutionDetails'

import type { WorkExecution } from './types'
import type { RefObject } from 'react'

/**
 * The row's details button. It takes no Tab stop: the keyboard opens it from the row, and
 * closing it puts focus back there.
 */
export function DetailsPopover({
  title,
  execution,
  open,
  row,
  onOpenChange,
  onOpenStep,
}: {
  title: string
  execution: WorkExecution
  open: boolean
  row: RefObject<HTMLButtonElement | null>
  onOpenChange: (open: boolean) => void
  onOpenStep: () => void
}) {
  const Icon = execution.lastTurn?.comparison === 'different' ? TriangleAlert : Info

  return (
    <Popover.Root open={open} onOpenChange={onOpenChange}>
      <Popover.Trigger
        tabIndex={-1}
        aria-hidden
        data-details
        title={t('Details of {title}', { title })}
        className="flex size-6 shrink-0 items-center justify-center rounded text-tertiary hover:bg-state-hover data-[popup-open]:bg-state-hover"
      >
        <Icon className="size-3.5" />
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Positioner side="bottom" align="end" sideOffset={4} className="z-50">
          <Popover.Popup
            finalFocus={row}
            className="max-h-[var(--available-height)] w-64 max-w-[var(--available-width)] overflow-y-auto rounded-lg border border-line-control bg-surface-raised p-3 shadow-lg outline-none"
          >
            <ExecutionDetails execution={execution} onOpen={onOpenStep} />
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  )
}
