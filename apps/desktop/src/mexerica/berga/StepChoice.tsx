// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { Popover } from '@base-ui/react/popover'
import { Info } from 'lucide-react'

import { t } from '../../i18n'

import { choiceDetails, choiceLine } from './choice-labels'

import type { BergaStep } from './step-types'

/** One line: which AI runs the step, why and how much of its plan was used. The rest is a detail. */
export function StepChoice({ step }: { step: Pick<BergaStep, 'choice' | 'routingReason'> }) {
  const { choice, routingReason } = step

  if (!choice)
    return routingReason ? <p className="mt-0.5 text-secondary">{routingReason}</p> : null

  return (
    <p className="mt-0.5 break-words text-secondary">
      {choiceLine(choice)}{' '}
      <Popover.Root>
        <Popover.Trigger
          openOnHover
          delay={150}
          aria-label={t('More about this AI')}
          className="inline-flex size-5 cursor-pointer items-center justify-center rounded align-[-4px] text-tertiary outline-none hover:text-primary focus-visible:ring-2 focus-visible:ring-line-focus data-[popup-open]:text-primary"
        >
          <Info aria-hidden className="size-3.5" />
        </Popover.Trigger>
        <Popover.Portal>
          <Popover.Positioner side="top" sideOffset={6} className="z-floating">
            <Popover.Popup
              style={{ transformOrigin: 'var(--transform-origin)' }}
              className="t-dropdown is-open flex max-w-[280px] flex-col gap-1 rounded-lg border border-line-control/60 bg-surface-raised px-2.5 py-2 text-[12px] leading-snug text-secondary shadow-[shadow:var(--surface-shadow)] outline-none"
            >
              {choiceDetails(choice).map((detail) => (
                <span key={detail}>{detail}</span>
              ))}
            </Popover.Popup>
          </Popover.Positioner>
        </Popover.Portal>
      </Popover.Root>
    </p>
  )
}
