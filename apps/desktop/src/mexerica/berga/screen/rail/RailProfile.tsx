import { SidebarUserEntry } from '../../../../components/sidebar/header'
import { MenuItem } from '../../../../components/ui/menu'
import { StatusDot } from '../../../../components/ui/status-dot'
import { MexeriquinhaImage } from '../../../MexeriquinhaImage'
import { ProfileNews } from '../../../shell/ProfileNews'
import { SkybergaEntry } from '../../../shell/SkybergaEntry'

import type { SkybergaRow } from '../../../shell/SkybergaEntry'
import type { ComponentProps } from 'react'

type Props = Omit<ComponentProps<typeof SidebarUserEntry>, 'compact' | 'extra'>

function Photo({ row, ...user }: Props & { row?: SkybergaRow }) {
  return (
    <div data-tour-target="settings" className="relative">
      <SidebarUserEntry
        compact
        {...user}
        extra={
          row && (
            <MenuItem
              icon={
                <MexeriquinhaImage
                  art="berga"
                  state="livre"
                  size={16}
                  className="size-4 object-contain"
                />
              }
              onClick={row.open}
            >
              {row.label}
            </MenuItem>
          )
        }
      />
      <ProfileNews />
      {row?.status === 'needed' && (
        <StatusDot
          tone="warning"
          label={row.label}
          className="pointer-events-none absolute bottom-0 end-0 ring-2 ring-[rgb(var(--color-appBg))]"
        />
      )}
    </div>
  )
}

/** The photo at the foot of the rail. Berga's new screen keeps Skyberga in its menu. */
export function RailProfile({ skyberga, ...user }: Props & { skyberga: boolean }) {
  return skyberga ? (
    <SkybergaEntry render={(row) => <Photo row={row} {...user} />} />
  ) : (
    <Photo {...user} />
  )
}
