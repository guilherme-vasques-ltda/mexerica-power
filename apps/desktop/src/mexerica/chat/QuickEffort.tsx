import { Popover } from '@base-ui/react/popover'
import { ChartNoAxesColumn, ChevronUp } from 'lucide-react'
import { useRef, useState } from 'react'

import { effortName } from '../../components/agent/panel/modelSelectorParts'
import { Button } from '../../components/ui/button'
import { t } from '../../i18n'
import { ChatEffortColumn } from './ChatEffortColumn'
import { effortRows } from './effortRows'

import type { SessionConfigOption } from '../../api/session-config-types'

export function QuickEffort({
  effort,
  disabled,
  onSelect,
}: {
  effort: SessionConfigOption
  disabled: boolean
  onSelect: (id: string, value: string) => void
}) {
  const [open, setOpen] = useState(false)
  const popup = useRef<HTMLDivElement>(null)

  if (!effortRows(effort).length) return null
  const level = effortName(effort)
  const label = level || t('Effort')

  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Popover.Trigger
        render={
          <Button
            data-quick-effort=""
            variant="ghost"
            size="xs"
            disabled={disabled}
            aria-label={[t('Select effort'), label].join(' · ')}
            className="h-7 min-w-0 max-w-[36cqw] @[380px]:text-[13px] gap-1 rounded-md px-1 aria-expanded:bg-state-selected"
          >
            <ChartNoAxesColumn aria-hidden className="size-3.5 shrink-0" />
            {level && <span className="hidden @[460px]:inline">{t('Effort')}</span>}
            <span className="truncate">{label}</span>
            <ChevronUp aria-hidden className="hidden size-3 shrink-0 @[380px]:block" />
          </Button>
        }
      />
      <Popover.Portal>
        <Popover.Positioner side="top" sideOffset={6} collisionPadding={12} className="z-floating">
          <Popover.Popup
            aria-label={t('Select effort')}
            initialFocus={() =>
              popup.current?.querySelector<HTMLElement>('[role=radio][tabindex="0"]') ?? true
            }
            ref={popup}
            className="t-dropdown is-open w-48 max-h-[var(--available-height)] overflow-auto rounded-lg border border-line-control bg-surface-raised shadow-[shadow:var(--surface-shadow)]"
          >
            <ChatEffortColumn
              effort={effort}
              disabled={disabled}
              onSelect={(id, value) => {
                setOpen(false)
                onSelect(id, value)
              }}
            />
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  )
}
