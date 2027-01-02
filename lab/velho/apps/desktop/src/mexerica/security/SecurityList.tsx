import { Ellipsis } from 'lucide-react'

import { Menu, MenuContent, MenuItem, MenuTrigger } from '../../components/ui/menu'

import type { ComponentType, ReactNode, SVGProps } from 'react'

export type RowIcon = ComponentType<SVGProps<SVGSVGElement>>

/** A group of the Security screen: its title outside, its rows inside one card. */
export function SecurityBlock({
  title,
  description,
  plain,
  children,
}: {
  title: string
  description?: string
  /** Children that bring their own card, such as a setup step. */
  plain?: boolean
  children: ReactNode
}) {
  return (
    <section className="mt-8">
      <h2 className="text-[14px] font-semibold text-main">{title}</h2>
      {description && <p className="mt-1 text-[12.5px] text-tertiary">{description}</p>}
      {plain ? (
        <div className="mt-3">{children}</div>
      ) : (
        <div className="mt-3 divide-y divide-line-control/70 rounded-xl border border-line-control/70 bg-surface-raised px-4">
          {children}
        </div>
      )}
    </section>
  )
}

/** One line of a block: an icon, the name, a quiet line under it and the action on the right. */
export function SecurityRow({
  icon: Icon,
  name,
  detail,
  action,
}: {
  icon: RowIcon
  name: string
  detail?: ReactNode
  action?: ReactNode
}) {
  return (
    <div className="flex items-center gap-3 py-3">
      <Icon aria-hidden="true" className="h-4 w-4 shrink-0 text-secondary" />
      <div className="min-w-0 flex-1">
        <p className="truncate text-[13px] font-medium text-main">{name}</p>
        {detail && <p className="mt-0.5 text-[12.5px] text-tertiary">{detail}</p>}
      </div>
      {action}
    </div>
  )
}

/** The ⋯ menu at the end of a row, for actions that are rare or remove something. */
export function RowMenu({
  label,
  items,
}: {
  label: string
  items: { label: string; destructive?: boolean; disabled?: boolean; onClick: () => void }[]
}) {
  return (
    <Menu>
      <MenuTrigger
        aria-label={label}
        className="flex size-7 shrink-0 items-center justify-center rounded-lg text-tertiary outline-none hover:bg-state-hover hover:text-main focus-visible:ring-1 focus-visible:ring-line-focus"
      >
        <Ellipsis aria-hidden="true" className="h-4 w-4" />
      </MenuTrigger>
      <MenuContent side="bottom" align="end">
        {items.map((item) => (
          <MenuItem
            key={item.label}
            destructive={item.destructive}
            disabled={item.disabled}
            onClick={item.onClick}
          >
            {item.label}
          </MenuItem>
        ))}
      </MenuContent>
    </Menu>
  )
}
