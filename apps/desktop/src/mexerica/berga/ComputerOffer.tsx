import { Popover } from '@base-ui/react/popover'
import clsx from 'clsx'

import { Button } from '../../components/ui/button'
import { t } from '../../i18n'

import type { RefObject } from 'react'

/** With no computer to run BERGA, a press on it offers to connect one or to open the Control tower. */
export function ComputerOffer({
  anchor,
  open,
  onOpenChange,
  side,
  onOpenComputers,
  onOpenTower,
}: {
  anchor: RefObject<HTMLButtonElement | null>
  open: boolean
  onOpenChange: (open: boolean) => void
  side: 'bottom' | 'right'
  onOpenComputers?: () => void
  onOpenTower: () => void
}) {
  return (
    <Popover.Root open={open} onOpenChange={onOpenChange}>
      <Popover.Portal>
        <Popover.Positioner
          anchor={anchor}
          side={side}
          align="start"
          sideOffset={side === 'right' ? 8 : 6}
          className="z-floating"
        >
          <Popover.Popup
            aria-label={t('Berga needs a computer')}
            className={(state) =>
              clsx(
                't-dropdown w-[272px] rounded-lg border border-line-control/60 bg-surface-raised p-3 shadow-[shadow:var(--surface-shadow)] outline-none',
                state.open && 'is-open',
                state.transitionStatus === 'ending' && 'is-closing',
              )
            }
          >
            <Popover.Title className="text-[13px] font-semibold text-primary">
              {t('Berga needs a computer')}
            </Popover.Title>
            <Popover.Description className="mt-1 text-[12.5px] leading-snug text-secondary">
              {t(
                'Connect a computer with an AI account to chat. The Control tower works without AI.',
              )}
            </Popover.Description>
            <div className="mt-3 flex flex-wrap gap-2">
              {onOpenComputers && (
                <Button
                  size="sm"
                  onClick={() => {
                    onOpenChange(false)
                    onOpenComputers()
                  }}
                >
                  {t('Connect a computer')}
                </Button>
              )}
              <Button
                size="sm"
                variant="secondary"
                onClick={() => {
                  onOpenChange(false)
                  onOpenTower()
                }}
              >
                {t('Open Control tower')}
              </Button>
            </div>
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  )
}
