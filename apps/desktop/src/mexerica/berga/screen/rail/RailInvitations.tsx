import { useContext } from 'react'

import { SidebarInvitations } from '../../../../components/sidebar/parts'
import { t } from '../../../../i18n'

import { RailNamesContext } from './railNames'

import type { ComponentProps } from 'react'

/** The invitations button, with its name under it in the named column. */
export function RailInvitations(props: ComponentProps<typeof SidebarInvitations>) {
  const button = <SidebarInvitations {...props} />

  if (!useContext(RailNamesContext)) return button

  return (
    <div className="flex flex-col items-center gap-0.5">
      {button}
      <span aria-hidden className="max-w-[68px] truncate text-[11px] text-secondary">
        {t('Invitations')}
      </span>
    </div>
  )
}
