import { ChevronDown, Lock, Users } from 'lucide-react'

import { Menu, MenuContent, MenuItem, MenuTrigger } from '../../components/ui/menu'
import { t } from '../../i18n'

import { channelAccess } from './channel'

import type { GeneralAccess } from '../../api/agent-types'

const CHOICES: GeneralAccess[] = ['none', 'view', 'reply']

/** Who in the team sees the channel; whoever looks after it changes that here. */
export function ChannelAccessRow({
  value,
  canManage,
  busy,
  onChange,
}: {
  value: GeneralAccess
  canManage: boolean
  busy: boolean
  onChange: (value: GeneralAccess) => void
}) {
  const Icon = value === 'none' ? Lock : Users
  const body = (
    <>
      <span className="flex size-8 shrink-0 items-center justify-center text-secondary">
        <Icon aria-hidden className="size-4" />
      </span>
      <span className="min-w-0 flex-1 text-start leading-snug">
        <span className="block text-[13px] font-medium text-main">{t('Who can see it')}</span>
        <span className="block text-[12px] text-secondary">{channelAccess(value).title}</span>
      </span>
    </>
  )
  const className = 'mt-2 flex min-h-12 w-full shrink-0 items-center gap-2.5 rounded-lg px-2 py-1'

  if (!canManage) return <div className={className}>{body}</div>

  return (
    <Menu>
      <MenuTrigger
        className={`${className} cursor-pointer outline-none hover:bg-state-hover focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-line-focus data-[popup-open]:bg-state-selected`}
      >
        {body}
        <ChevronDown aria-hidden className="size-4 shrink-0 text-tertiary" />
      </MenuTrigger>
      <MenuContent side="top" align="end" className="w-[280px]">
        {CHOICES.map((choice) => {
          const { title, detail } = channelAccess(choice)

          return (
            <MenuItem
              key={choice}
              selected={choice === value}
              disabled={busy}
              onClick={() => choice !== value && onChange(choice)}
            >
              <span className="block">{title}</span>
              <span className="block text-[12px] text-secondary">{detail}</span>
            </MenuItem>
          )
        })}
      </MenuContent>
    </Menu>
  )
}
