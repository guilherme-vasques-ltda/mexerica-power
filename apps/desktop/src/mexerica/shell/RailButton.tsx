// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { Button as BaseButton } from '@base-ui/react/button'
import clsx from 'clsx'
import { forwardRef, useContext } from 'react'

import { Kbd } from '../../components/ui/kbd'
import { Tooltip } from '../../components/ui/tooltip'
import { RailNamesContext } from '../berga/screen/rail/railNames'

import type { ReactNode } from 'react'

export type RailButtonProps = Omit<BaseButton.Props, 'className' | 'children'> & {
  /** What the button does: its accessible name and the tooltip beside it. */
  label: string
  /** The short name under the icon, where the column shows names; without one, the label. */
  name?: string
  /** An existing shortcut for the same action, shown next to the name. */
  shortcut?: string
  icon: ReactNode
  /** A marker on the icon's corner (an update waiting, something new). */
  badge?: ReactNode
  className?: string
}

/**
 * An icon-only button of the icon rail, the same size as its tabs. Like
 * `IconButton` it always has a label, shown beside it on hover and focus; it
 * forwards its ref and props, so a menu or popover trigger can render it.
 */
export const RailButton = forwardRef<HTMLButtonElement, RailButtonProps>(function RailButton(
  { label, name, shortcut, icon, badge, className, ...props },
  ref,
) {
  const named = useContext(RailNamesContext)

  return (
    <Tooltip
      side="right"
      content={
        <span className="flex items-center gap-2">
          {label}
          {shortcut && <Kbd combo={shortcut} />}
        </span>
      }
      trigger={
        <BaseButton
          ref={ref}
          aria-label={label}
          data-rail-entry={named ? '' : undefined}
          className={clsx(
            'titlebar-no-drag relative inline-flex size-9 shrink-0 cursor-pointer items-center justify-center rounded-[10px] text-secondary outline-none',
            'transition-[background-color,color,transform] duration-150 ease-out',
            'hover:bg-[var(--sidebar-overlay-hover)] hover:text-primary active:scale-[0.94]',
            'aria-pressed:bg-[var(--sidebar-overlay-active)] aria-pressed:text-primary',
            'data-[popup-open]:bg-[var(--sidebar-overlay-active)] data-[popup-open]:text-primary',
            'focus-visible:ring-2 focus-visible:ring-line-focus [&_svg]:size-[18px]',
            className,
          )}
          {...props}
        />
      }
    >
      {icon}
      {named && <span data-rail-name="">{name ?? label}</span>}
      {badge}
    </Tooltip>
  )
})
