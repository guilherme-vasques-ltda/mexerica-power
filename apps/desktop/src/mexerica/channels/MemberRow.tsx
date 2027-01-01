import clsx from 'clsx'

import { PersonFace } from '../../components/agent/PersonFace'
import { Menu, MenuContent, MenuTrigger } from '../../components/ui/menu'

import type { Pickable } from '../../components/agent/PersonFace'
import type { ReactNode } from 'react'

/** Someone in the channel: their face, name and one line about them. With `menu`, the row opens what can be done. */
export function MemberRow({
  person,
  name,
  detail,
  dot,
  dim,
  menu,
  onClosed,
}: {
  person: Pickable
  name: ReactNode
  detail?: string
  /** The colour of the dot before `detail`. */
  dot?: string
  dim?: boolean
  menu?: ReactNode
  /** After the menu gave the focus back, for a choice that moves it elsewhere. */
  onClosed?: () => void
}) {
  const face = (
    <>
      <PersonFace
        person={person}
        size={32}
        className={clsx('!rounded-full', dim && 'opacity-50')}
      />
      <span className="min-w-0 flex-1 text-start leading-snug">
        <span className="block truncate text-[13px] font-medium text-main">
          <bdi>{name}</bdi>
        </span>
        {detail && (
          <span className="flex min-w-0 items-center gap-1.5 text-[12px] text-secondary">
            {dot && <span aria-hidden className={clsx('size-1.5 shrink-0 rounded-full', dot)} />}
            <bdi className="truncate">{detail}</bdi>
          </span>
        )}
      </span>
    </>
  )
  const className = 'flex min-h-11 w-full items-center gap-2.5 rounded-lg px-2 py-1'

  if (!menu) return <div className={className}>{face}</div>

  return (
    <Menu onOpenChangeComplete={(open) => !open && onClosed?.()}>
      <MenuTrigger
        className={clsx(
          className,
          'cursor-pointer outline-none transition-colors hover:bg-state-hover focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-line-focus data-[popup-open]:bg-state-selected motion-reduce:transition-none',
        )}
      >
        {face}
      </MenuTrigger>
      <MenuContent side="left" className="w-[248px]">
        {menu}
      </MenuContent>
    </Menu>
  )
}
