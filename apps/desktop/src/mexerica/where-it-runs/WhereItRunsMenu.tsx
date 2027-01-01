// Mexerica (MEP-2769): the computer a conversation runs on, and a menu of the others. It only
// shows places and reports the one picked.
import clsx from 'clsx'
import { Cloud, Laptop, Monitor, Settings2 } from 'lucide-react'

import { Menu, MenuContent, MenuItem, MenuTrigger } from '../../components/ui/menu'
import { t } from '../../i18n'

import type { CurrentPlace, Place } from './places'
import type { RefObject } from 'react'

const ICON = { this: Laptop, other: Monitor, cloud: Cloud } as const
const DOT = { warning: 'bg-warning', error: 'bg-error' } as const

export function WhereItRunsMenu({
  current,
  places,
  itemLabel,
  onPick,
  onSettings,
  open,
  onOpenChange,
  status,
  triggerRef,
  anchor,
}: {
  current: CurrentPlace
  places: Place[]
  itemLabel: (place: Place) => string
  onPick: (place: Place) => void
  onSettings?: () => void
  open: boolean
  onOpenChange: (open: boolean) => void
  /** What is wrong with the current place, if anything. */
  status?: { tone: keyof typeof DOT; label: string } | null
  triggerRef?: RefObject<HTMLButtonElement | null>
  /** Another button stands for the menu, which then draws none of its own. */
  anchor?: RefObject<HTMLElement | null>
}) {
  const Current = ICON[current.kind]
  const label = [t('Runs on {name}', { name: current.name }), status?.label]
    .filter(Boolean)
    .join(' · ')

  return (
    <Menu open={open} onOpenChange={onOpenChange}>
      {!anchor && (
        <MenuTrigger
          ref={triggerRef}
          data-keep=""
          aria-label={label}
          title={label}
          className="inline-flex h-7 shrink-0 items-center gap-1.5 rounded-md px-1.5 text-[12px] text-secondary hover:bg-state-hover hover:text-main focus-visible:ring-2 focus-visible:ring-line-focus"
        >
          <Current aria-hidden className="size-3.5 shrink-0 text-action-primary" />
          <span className="hidden max-w-32 truncate @[400px]:inline">{current.name}</span>
          {status && (
            <span
              aria-hidden
              className={clsx('size-1.5 shrink-0 rounded-full', DOT[status.tone])}
            />
          )}
        </MenuTrigger>
      )}
      <MenuContent side="top" className="w-64" anchor={anchor} finalFocus={anchor}>
        {places.length === 0 ? (
          <>
            <p className="px-2.5 py-1.5 text-xs text-tertiary">
              {t('No other computer connected')}
            </p>
            {onSettings && (
              <MenuItem icon={<Settings2 className="size-3.5" />} onClick={onSettings}>
                {t('Open Computers')}
              </MenuItem>
            )}
          </>
        ) : (
          <div className="max-h-72 overflow-auto">
            {places.map((place) => {
              const Icon = ICON[place.kind]

              return (
                <MenuItem
                  key={place.id}
                  icon={<Icon aria-hidden className="size-3.5" />}
                  unavailable={Boolean(place.disabledReason)}
                  onClick={() => onPick(place)}
                >
                  <span className="block truncate">{itemLabel(place)}</span>
                  {place.disabledReason && (
                    <span className="block text-[11px] text-tertiary">{place.disabledReason}</span>
                  )}
                </MenuItem>
              )
            })}
          </div>
        )}
      </MenuContent>
    </Menu>
  )
}
