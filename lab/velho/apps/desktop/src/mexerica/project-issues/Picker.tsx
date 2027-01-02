// One list to choose from, opened next to whatever asked for it, with a search of its own.
import { Combobox } from '@base-ui/react/combobox'
import { Check, ChevronRight } from 'lucide-react'

import { useSuspendTitlebarDrag } from '../../hooks/useSuspendTitlebarDrag'
import { t } from '../../i18n'

import type { ReactNode } from 'react'

export type Choice = {
  value: string
  label: string
  icon?: ReactNode
  selected?: boolean
  /** Opens another list. */
  more?: boolean
}

export type PickerProps = {
  anchor: Element | null
  label: string
  choices: Choice[]
  onPick: (value: string) => void
  onClose: () => void
}

export function Picker({ anchor, label, choices, onPick, onClose }: PickerProps) {
  useSuspendTitlebarDrag(true)
  const close = () => {
    onClose()
    if (anchor instanceof HTMLElement && anchor.isConnected) anchor.focus({ preventScroll: true })
  }

  return (
    <Combobox.Root<Choice>
      open
      items={choices}
      value={null}
      autoHighlight
      itemToStringLabel={(choice) => choice.label}
      onValueChange={(choice) => choice && onPick(choice.value)}
      onOpenChange={(open, details) => {
        if (!open && details.reason !== 'item-press') close()
      }}
    >
      <Combobox.Portal>
        <Combobox.Positioner anchor={anchor} align="start" sideOffset={4} className="z-floating">
          <Combobox.Popup
            aria-label={label}
            className="titlebar-no-drag flex max-h-[340px] w-[252px] flex-col overflow-hidden rounded-xl border border-line-control bg-surface-raised shadow-[shadow:var(--surface-shadow-raised)]"
          >
            <Combobox.Input
              aria-label={t('Search options')}
              placeholder={t('Search')}
              className="w-full border-b border-line-control bg-transparent px-3 py-2.5 text-[13px] text-main outline-none placeholder:text-tertiary focus:border-line-focus"
            />
            <Combobox.Empty className="px-3 py-2 text-[12.5px] text-tertiary empty:hidden">
              {t('Nothing found.')}
            </Combobox.Empty>
            <Combobox.List className="min-h-0 overflow-y-auto p-1 scrollbar-thin empty:hidden">
              {(choice: Choice) => (
                <Combobox.Item
                  key={choice.value}
                  value={choice}
                  aria-checked={choice.selected}
                  className="flex min-h-8 cursor-default select-none items-center gap-2 rounded-lg px-2 text-[13px] text-main outline-none data-[highlighted]:bg-state-hover"
                >
                  {choice.icon}
                  <span className="min-w-0 flex-1 truncate">{choice.label}</span>
                  {choice.selected && <Check className="h-3.5 w-3.5 shrink-0" aria-hidden />}
                  {choice.more && (
                    <ChevronRight
                      className="h-3.5 w-3.5 shrink-0 text-tertiary rtl:rotate-180"
                      aria-hidden
                    />
                  )}
                </Combobox.Item>
              )}
            </Combobox.List>
          </Combobox.Popup>
        </Combobox.Positioner>
      </Combobox.Portal>
    </Combobox.Root>
  )
}
