// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { Popover } from '@base-ui/react/popover'
import clsx from 'clsx'
import { useRef } from 'react'

import { useSuspendTitlebarDrag } from '../../hooks/useSuspendTitlebarDrag'
import { t } from '../../i18n'

import { ChatEngineRow } from './ChatEngineRow'
import { ChatModelChoices } from './ChatModelChoices'
import { ModelPresets } from './ModelPresets'
import type { ModelControl } from '../../components/agent/panel/ModelSelector'
import { ChatPickerColumns } from './ChatPickerColumns'

import type { SessionConfigOption } from '../../api/session-config-types'
import type { ChatEngine } from './ChatEngineRow'
import type { ReactNode, RefObject } from 'react'

export function ChatModelPicker({
  model,
  effort,
  open,
  setOpen,
  onOpenChangeComplete,
  blocked,
  onSelect,
  onSelectEffort,
  runtimeId,
  provider,
  teamId,
  trigger,
  chipRef,
  menuRef,
  finalFocus,
  footer,
  engine,
  side,
  engineRow,
  presets,
}: {
  model: SessionConfigOption
  /** The model's effort, shown as its own column when the engine is offered too. */
  effort?: SessionConfigOption
  open: boolean
  setOpen: (open: boolean) => void
  onOpenChangeComplete?: (open: boolean) => void
  blocked: boolean
  onSelect: (value: string, nextEffort?: string) => void
  onSelectEffort: (configId: string, value: string) => void
  runtimeId?: string
  provider?: string
  teamId?: string
  trigger: ReactNode
  chipRef: RefObject<HTMLElement | null>
  menuRef: RefObject<HTMLDivElement | null>
  finalFocus: () => boolean | HTMLElement
  footer: ReactNode
  /** The runtime, offered above the models so it is picked first. */
  engine?: ChatEngine
  side: 'top' | 'bottom'
  /** The row naming where the chat runs, which opens the full runtime list; off where that row is shown already. */
  engineRow: boolean
  presets?: ModelControl
}) {
  const searchRef = useRef<HTMLInputElement>(null)

  useSuspendTitlebarDrag(open)

  return (
    <Popover.Root open={open} onOpenChange={setOpen} onOpenChangeComplete={onOpenChangeComplete}>
      {trigger}
      <Popover.Portal>
        <Popover.Positioner
          anchor={chipRef}
          align="end"
          side={side}
          sideOffset={8}
          collisionPadding={12}
          className="z-floating"
        >
          <Popover.Popup
            ref={menuRef}
            initialFocus={searchRef}
            finalFocus={finalFocus}
            aria-label={t('Select model')}
            className={({ open: shown, transitionStatus }) =>
              clsx(
                't-dropdown titlebar-no-drag flex flex-col rounded-xl border border-line-control/60 bg-surface-raised shadow-[shadow:var(--surface-shadow)] outline-none',
                engine
                  ? '@container/picker h-[min(var(--available-height),32rem)] w-[min(46rem,var(--available-width))] overflow-auto scrollbar-thin'
                  : 'max-h-[min(var(--available-height),29rem)] w-[min(22rem,var(--available-width))] overflow-auto scrollbar-thin',
                shown && 'is-open',
                transitionStatus === 'ending' && 'is-closing',
              )
            }
            style={{ transformOrigin: 'var(--transform-origin)' }}
          >
            <ModelPresets control={presets} blocked={blocked}>
              {engine && engineRow && (
                <ChatEngineRow engine={engine} onLeave={() => setOpen(false)} />
              )}
              {engine ? (
                <ChatPickerColumns
                  {...{
                    engine,
                    model,
                    effort,
                    blocked,
                    onSelect,
                    onSelectEffort,
                    runtimeId,
                    teamId,
                    searchRef,
                  }}
                  close={() => setOpen(false)}
                />
              ) : (
                <ChatModelChoices
                  {...{ model, blocked, onSelect, runtimeId, provider, teamId, searchRef }}
                />
              )}
              {footer}
            </ModelPresets>
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  )
}
